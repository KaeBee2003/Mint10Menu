// widgets/screentimeWidget.js
'use strict';

const St = imports.gi.St;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Clutter = imports.gi.Clutter;
const Pango = imports.gi.Pango;
const WidgetBase = require('./widgets/widgetBase');

let PangoCairo = null;
try { PangoCairo = imports.gi.PangoCairo; } catch (_) {}

function expandPath(p) {
    const HOME = GLib.get_home_dir();
    return (p || '').replace(/^~/, HOME);
}

function decodeBytes(b) {
    if (!b || !b.length) return '';
    try { return imports.byteArray.toString(b); } catch(_) {}
    try { return new TextDecoder('utf-8').decode(b); } catch(_) {}
    return '';
}

function getLocalISODate(date) {
    let y = date.getFullYear();
    let m = String(date.getMonth() + 1).padStart(2, '0');
    let d = String(date.getDate()).padStart(2, '0');
    return y + '-' + m + '-' + d;
}

function hexToRgb(hex) {
    let s = String(hex || '').trim().replace(/^#/, '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    if (!/^[0-9a-fA-F]{6}$/.test(s)) return [1, 1, 1];
    return [
        parseInt(s.slice(0, 2), 16) / 255,
        parseInt(s.slice(2, 4), 16) / 255,
        parseInt(s.slice(4, 6), 16) / 255,
    ];
}

class ScreentimeWidget extends WidgetBase {
    constructor(tileData, applet) {
        super(tileData, applet);
        this._daysData = null;
        this._lastFetchTime = 0;
        this._layoutBox = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_expand: true
        });
        this.contentActor.add_child(this._layoutBox);
    }

    buildUI() {
        this._showLoading();
    }

    refresh(forceRefresh = false) {
        const config = this.tileData.config || {};
        const refreshRate = config.refreshIntervalSec || 60;
        const cacheTTL = Math.max(30000, refreshRate * 1000);

        if (!forceRefresh && this._daysData && (Date.now() - this._lastFetchTime < cacheTTL)) {
            this._renderUI(this._daysData);
            this._scheduleRefresh(refreshRate, () => this.refresh());
            return;
        }

        try {
            const daysData = this._loadChartData();
            this._daysData = daysData;
            this._lastFetchTime = Date.now();
            this._renderUI(daysData);
        } catch (e) {
            global.logError('[ScreentimeWidget] Refresh error: ' + e);
            this._showError('Error loading screen time');
        }

        this._scheduleRefresh(refreshRate, () => this.refresh());
    }

    _getLogicalDate(logicalMidnightStr) {
        let lm = logicalMidnightStr || "06:00";
        let parts = lm.split(':');
        let lmHour = parseInt(parts[0]) || 0;
        let lmMin = parseInt(parts[1]) || 0;
        let lmVal = lmHour + lmMin / 60;

        let now = new Date();
        let nowVal = now.getHours() + now.getMinutes() / 60;

        let targetDate = new Date(now);

        if (lmVal <= 12) {
            if (nowVal < lmVal) {
                targetDate.setDate(targetDate.getDate() - 1);
            }
        } else {
            if (nowVal >= lmVal) {
                targetDate.setDate(targetDate.getDate() + 1);
            }
        }
        return getLocalISODate(targetDate);
    }

    _loadChartData() {
        const config = this.tileData.config || {};
        let csvPath = config.csvPath || '~/.config/screentime-desklet/uptime_log.csv';
        let csv = expandPath(csvPath);
        let logicalToday = this._getLogicalDate(config.logicalMidnight || '06:00');
        
        let fileExists = GLib.file_test(csv, GLib.FileTest.EXISTS);
        let logMap = {};
        if (fileExists) {
            let [ok, raw] = GLib.file_get_contents(csv);
            if (ok) {
                let lines = decodeBytes(raw).trim().split(/\r?\n/).filter(l => l.trim().length > 0);
                for (let line of lines) {
                    let parts = line.split(',');
                    if (parts.length >= 3) {
                        let dStr = parts[0].trim();
                        let h = parseInt(parts[1]) || 0;
                        let m = parseInt(parts[2]) || 0;
                        logMap[dStr] = h * 60 + m;
                    }
                }
            }
        }
        
        let days = [];
        let parts = logicalToday.split('-');
        let todayObj = new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]));
        for (let i = 6; i >= 0; i--) {
            let target = new Date(todayObj);
            target.setDate(todayObj.getDate() - i);
            let iso = getLocalISODate(target);
            let label = target.toLocaleDateString('en-US', { weekday: 'short' });
            let mins = logMap[iso] || 0;
            let hours = (mins / 60).toFixed(1);
            days.push({ iso: iso, label: label, mins: mins, hours: hours });
        }
        return days;
    }

    _isCompact() {
        return (this.tileData.w || 4) <= 2;
    }

    _getLimits() {
        const config = this.tileData.config || {};
        return {
            maxMins:  (config.limitMax  || 16) * 60,
            warnMins: (config.limitWarn || 8)  * 60,
            critMins: (config.limitCrit || 12) * 60,
            colorLow:  config.colorLow  || '#a8c7fa',
            colorMed:  config.colorMed  || '#f6993f',
            colorHigh: config.colorHigh || '#e3361f',
        };
    }

    _pickColor(mins, limits) {
        if (mins >= limits.critMins) return limits.colorHigh;
        if (mins >= limits.warnMins) return limits.colorMed;
        return limits.colorLow;
    }

    _renderUI(daysData) {
        this._layoutBox.remove_all_children();

        const limits = this._getLimits();
        if (this._isCompact()) {
            this._renderCompact(daysData, limits);
            return;
        }

        const { maxMins } = limits;

        // Root container
        const root = new St.BoxLayout({
            vertical: true,
            style: 'background-color: transparent; padding: 8px 10px;',
            x_expand: true,
            y_expand: true
        });
        this._layoutBox.add_child(root);

        // Today's total (last item in array)
        let todayData = daysData[daysData.length - 1];
        let todayHours = Math.floor(todayData.mins / 60);
        let todayMins = todayData.mins % 60;

        // Main Content Row (Left: 7-Day Bar Chart, Right: Used for Xh Ym Display)
        const bodyRow = new St.BoxLayout({
            vertical: false,
            style: 'padding: 0px;',
            x_expand: true,
            y_expand: true,
            y_align: Clutter.ActorAlign.CENTER
        });
        root.add_child(bodyRow);

        // Left Section: 7-Day Bar Chart
        const chartRow = new St.BoxLayout({
            vertical: false,
            x_expand: false
        });
        bodyRow.add_child(chartRow);

        const chartHeight = 56;

        for (let i = 0; i < daysData.length; i++) {
            let day = daysData[i];
            let isToday = (i === daysData.length - 1);

            let dayCol = new St.BoxLayout({
                vertical: true,
                style: 'margin: 0px 3px;',
                x_expand: false,
                x_align: St.Align.MIDDLE,
                opacity: isToday ? 255 : 128
            });

            // Hours label
            let hrsLabel = new St.Label({
                text: parseFloat(day.hours) + 'h',
                style: 'color: ' + (isToday ? '#ffffff' : 'rgba(255, 255, 255, 0.65)') + ';'
                     + 'font-family: "Inter", sans-serif; font-size: 8px; font-weight: 600; text-align: center;'
            });
            dayCol.add_child(hrsLabel);

            // Bar Track
            let track = new St.BoxLayout({
                vertical: true,
                style: 'min-height: ' + chartHeight + 'px; height: ' + chartHeight + 'px; min-width: 18px; width: 18px;'
                     + 'background-color: rgba(255, 255, 255, 0.06);'
                     + 'border-radius: 4px; margin: 2px 0px;',
                x_align: St.Align.MIDDLE,
                y_align: St.Align.END,
                y_expand: true
            });

            // Top spacer so bar fills from bottom
            track.add_child(new St.Widget({ y_expand: true }));

            // Bar Fill
            let fillHeight = Math.max(0, Math.min(chartHeight, Math.round((day.mins / maxMins) * chartHeight)));

            let barClr = this._pickColor(day.mins, limits);

            let fill = new St.Widget({
                style: 'min-height: ' + fillHeight + 'px; height: ' + fillHeight + 'px; min-width: 18px; width: 18px;'
                     + 'background-color: ' + barClr + ';'
                     + 'border-radius: 3px 3px 0px 0px;'
            });
            track.add_child(fill);
            dayCol.add_child(track);

            // Day label
            let dayLabel = new St.Label({
                text: day.label,
                style: 'color: ' + (isToday ? '#ffffff' : 'rgba(255, 255, 255, 0.5)') + ';'
                     + 'font-family: "Inter", sans-serif; font-size: 8px; font-weight: 600; text-align: center;'
            });
            dayCol.add_child(dayLabel);

            chartRow.add_child(dayCol);
        }

        // Right Section: Current Day Screen Time (Center-Aligned Stacked Display)
        const rightBox = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_expand: true,
            style: 'margin-left: 8px; padding-left: 4px; border-left: 1px solid rgba(255, 255, 255, 0.08);'
        });
        rightBox.set_x_align(Clutter.ActorAlign.CENTER);
        rightBox.set_y_align(Clutter.ActorAlign.CENTER);
        bodyRow.add_child(rightBox);

        const usedTitle = new St.Label({
            text: 'Used for',
            style: 'color: rgba(255, 255, 255, 0.6); font-size: 11px; font-weight: 700; font-family: "Inter", sans-serif; text-align: center; margin-bottom: 2px;'
        });
        usedTitle.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
        usedTitle.clutter_text.set_line_wrap(false);
        usedTitle.set_x_align(Clutter.ActorAlign.CENTER);
        rightBox.add_child(usedTitle);

        let todayClr = this._pickColor(todayData.mins, limits);

        const hoursLabel = new St.Label({
            text: todayHours + 'h',
            style: 'color: ' + todayClr + '; font-size: 18px; font-weight: 800; font-family: "Inter", sans-serif; text-align: center;'
        });
        hoursLabel.set_x_align(Clutter.ActorAlign.CENTER);
        rightBox.add_child(hoursLabel);

        const minsLabel = new St.Label({
            text: todayMins + 'm',
            style: 'color: ' + todayClr + '; font-size: 18px; font-weight: 800; font-family: "Inter", sans-serif; text-align: center;'
        });
        minsLabel.set_x_align(Clutter.ActorAlign.CENTER);
        rightBox.add_child(minsLabel);
    }

    // ── Compact (2×2) donut layout ────────────────────────────────────────────
    _renderCompact(daysData, limits) {
        const todayData = daysData[daysData.length - 1] || { mins: 0 };
        const mins = todayData.mins || 0;

        const root = new St.BoxLayout({
            vertical: true,
            style: 'background-color: transparent; padding: 6px;',
            x_expand: true,
            y_expand: true
        });
        this._layoutBox.add_child(root);

        const area = new St.DrawingArea({
            x_expand: true,
            y_expand: true
        });
        area._donut = {
            mins: mins,
            maxMins: limits.maxMins,
            rgb: hexToRgb(this._pickColor(mins, limits)),
            label: Math.floor(mins / 60) + 'h ' + (mins % 60) + 'm'
        };
        area.connect('repaint', a => this._paintDonut(a));
        root.add_child(area);
        area.queue_repaint();
    }

    _paintDonut(area) {
        const state = area._donut;
        const cr = area.get_context();
        const [w, h] = area.get_surface_size();
        if (!state || !w || !h) {
            cr.$dispose();
            return;
        }

        const cx = w / 2;
        const cy = h / 2;
        const size = Math.min(w, h);
        const thickness = Math.max(6, Math.round(size * 0.14));
        const radius = Math.max(1, size / 2 - thickness / 2 - 1);
        const FULL = Math.PI * 2;

        try { cr.setLineCap(1); } catch (_) {}

        // Empty track
        cr.setLineWidth(thickness);
        cr.setSourceRGBA(1, 1, 1, 0.08);
        cr.arc(cx, cy, radius, 0, FULL);
        cr.stroke();

        // Today's usage, coloured by the same thresholds as the bar graph
        const frac = state.maxMins > 0
            ? Math.max(0, Math.min(1, state.mins / state.maxMins))
            : 0;
        if (frac > 0.002) {
            const [r, g, b] = state.rgb;
            cr.setSourceRGBA(r, g, b, 1);
            if (frac >= 0.9995) {
                cr.arc(cx, cy, radius, 0, FULL);
            } else {
                cr.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + FULL * frac);
            }
            cr.stroke();
        }

        // Caption + time spent today, centred inside the ring
        if (PangoCairo) {
            try {
                const [r, g, b] = state.rgb;
                const timePx = Math.max(10, Math.round(size * 0.13));
                const capPx  = Math.max(8, Math.round(size * 0.085));
                const gap    = Math.max(1, Math.round(size * 0.01));

                const makeLayout = (text, px) => {
                    const layout = PangoCairo.create_layout(cr);
                    const fd = Pango.FontDescription.from_string('Inter');
                    fd.set_weight(Pango.Weight.BOLD);
                    fd.set_absolute_size(px * Pango.SCALE);
                    layout.set_font_description(fd);
                    layout.set_text(text, -1);
                    return layout;
                };

                const capLayout  = makeLayout('Used for', capPx);
                const timeLayout = makeLayout(state.label, timePx);
                const [cw, ch] = capLayout.get_pixel_size();
                const [tw, th] = timeLayout.get_pixel_size();
                const top = cy - (ch + gap + th) / 2;

                cr.setSourceRGBA(1, 1, 1, 0.6);
                cr.moveTo(cx - cw / 2, top);
                PangoCairo.show_layout(cr, capLayout);

                cr.setSourceRGBA(r, g, b, 1);
                cr.moveTo(cx - tw / 2, top + ch + gap);
                PangoCairo.show_layout(cr, timeLayout);
            } catch (e) {
                global.logError('[ScreentimeWidget] Donut label error: ' + e);
            }
        }

        cr.$dispose();
    }
}

module.exports = ScreentimeWidget;
