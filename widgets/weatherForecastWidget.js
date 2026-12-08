// widgets/weatherForecastWidget.js — yellow current-conditions panel + 5-day forecast list
'use strict';

const St = imports.gi.St;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Clutter = imports.gi.Clutter;
const Mainloop = imports.mainloop;
const Pango = imports.gi.Pango;
const WidgetBase = require('./widgets/widgetBase');

const ICON_DIR = GLib.get_home_dir() + '/.local/share/cinnamon/applets/MintTenMenu@kb/assets/weather_icons/';

const WMO = {
    0:  { text: 'Clear sky',        icon: 'clear-day' },
    1:  { text: 'Mainly clear',     icon: 'clear-day' },
    2:  { text: 'Partly cloudy',    icon: 'partly-cloudy-day' },
    3:  { text: 'Overcast',         icon: 'cloudy' },
    45: { text: 'Fog',              icon: 'fog' },
    48: { text: 'Rime fog',         icon: 'fog' },
    51: { text: 'Light drizzle',    icon: 'rain' },
    53: { text: 'Drizzle',          icon: 'rain' },
    55: { text: 'Heavy drizzle',    icon: 'rain' },
    56: { text: 'Freezing drizzle', icon: 'rain' },
    57: { text: 'Freezing drizzle', icon: 'rain' },
    61: { text: 'Light rain',       icon: 'rain' },
    63: { text: 'Rain',             icon: 'rain' },
    65: { text: 'Heavy rain',       icon: 'rain' },
    66: { text: 'Freezing rain',    icon: 'rain' },
    67: { text: 'Freezing rain',    icon: 'rain' },
    71: { text: 'Light snow',       icon: 'snow' },
    73: { text: 'Snow',             icon: 'snow' },
    75: { text: 'Heavy snow',       icon: 'snow' },
    77: { text: 'Snow grains',      icon: 'snow' },
    80: { text: 'Rain showers',     icon: 'partly-cloudy-day-rain' },
    81: { text: 'Rain showers',     icon: 'partly-cloudy-day-rain' },
    82: { text: 'Heavy showers',    icon: 'partly-cloudy-day-rain' },
    85: { text: 'Snow showers',     icon: 'snow' },
    86: { text: 'Snow showers',     icon: 'snow' },
    95: { text: 'Thunderstorm',     icon: 'thunderstorms' },
    96: { text: 'Thunderstorm',     icon: 'thunderstorms' },
    99: { text: 'Thunderstorm',     icon: 'thunderstorms' },
};

function weatherInfo(code, isDay) {
    const info = WMO[code] || { text: 'Unknown', icon: 'cloudy' };
    if (isDay !== false) return info;
    if (info.icon === 'clear-day') {
        return { text: info.text, icon: 'clear-night' };
    }
    if (info.icon === 'partly-cloudy-day' || info.icon === 'partly-cloudy-day-rain') {
        return { text: info.text, icon: 'partly-cloudy-night' };
    }
    return info;
}

function weatherGroup(code) {
    if (code === 0 || code === 1) return 'clear';
    if (code === 2) return 'partly';
    if (code === 3) return 'cloudy';
    if (code === 45 || code === 48) return 'fog';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return 'rain';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
    if (code >= 95) return 'thunder';
    return 'cloudy';
}

// Left-panel palettes: light panels use dark text and silhouette icons,
// night panels use light text and the full-colour icon set.
const PALETTES = {
    dawn: {
        clear:   { bg: '#FFD9A8', fg: '#2A1A08' },
        partly:  { bg: '#FFDFB8', fg: '#2A1A08' },
        cloudy:  { bg: '#E9D8C8', fg: '#241C14' },
        fog:     { bg: '#E4D6C8', fg: '#241C14' },
        rain:    { bg: '#CDBDBB', fg: '#241A19' },
        snow:    { bg: '#F4E8DE', fg: '#241C14' },
        thunder: { bg: '#C9BFCA', fg: '#221A28' },
    },
    day: {
        clear:   { bg: '#FFD60A', fg: '#0D0D0D' },
        partly:  { bg: '#BFE0F7', fg: '#0D1B26' },
        cloudy:  { bg: '#D3DBE2', fg: '#131A20' },
        fog:     { bg: '#D9D6CF', fg: '#1A1815' },
        rain:    { bg: '#AFCBE4', fg: '#0E1C29' },
        snow:    { bg: '#E3EFFB', fg: '#12212E' },
        thunder: { bg: '#BDB6D8', fg: '#1B1626' },
    },
    dusk: {
        clear:   { bg: '#FFB8A0', fg: '#2A0F06' },
        partly:  { bg: '#FFC4AE', fg: '#2A0F06' },
        cloudy:  { bg: '#E3C3BD', fg: '#241412' },
        fog:     { bg: '#DCC6C1', fg: '#241412' },
        rain:    { bg: '#C3AFB6', fg: '#20161A' },
        snow:    { bg: '#EEDDDC', fg: '#241616' },
        thunder: { bg: '#BEB0C4', fg: '#1E1624' },
    },
    night: {
        clear:   { bg: '#16213E', fg: '#F2F5FF' },
        partly:  { bg: '#1B2740', fg: '#EEF2FF' },
        cloudy:  { bg: '#202A35', fg: '#E6EDF3' },
        fog:     { bg: '#2A2C31', fg: '#EAEAEA' },
        rain:    { bg: '#16283A', fg: '#E6EFFA' },
        snow:    { bg: '#24333F', fg: '#EDF5FC' },
        thunder: { bg: '#241C38', fg: '#EFEAFB' },
    },
};

class WeatherForecastWidget extends WidgetBase {
    constructor(tileData, applet) {
        super(tileData, applet);

        this._cache = {};
        this._locationIndex = 0;
        this._cycleTimeoutId = null;

        this._viewport = new St.Widget({
            clip_to_allocation: true,
            x_expand: true,
            y_expand: true,
            style: 'background-color: transparent; margin: 0; padding: 0;'
        });
        this._contentActor.add_child(this._viewport);

        this._card = null;
    }

    buildUI() {
        this._showLoading();
    }

    refresh(forceRefresh = false) {
        const config = this.tileData.config || {};
        let locations = config.locations;
        if (!locations || !Array.isArray(locations) || locations.length === 0) {
            locations = [''];
        }

        const refreshRate = (config.refreshIntervalMin || 15) * 60;
        const cacheTTL = Math.max(120000, refreshRate * 1000);

        const allFresh = locations.every(loc => {
            const c = this._cache[loc];
            return c && (Date.now() - c.time < cacheTTL);
        });

        if (!forceRefresh && allFresh && Object.keys(this._cache).length > 0) {
            this._locationIndex = 0;
            this._displayCurrentLocation();
            this._scheduleCycle();
            this._scheduleRefresh(refreshRate, () => this.refresh());
            return;
        }

        this._clearCycle();

        let pending = locations.length;
        let hasError = false;

        locations.forEach(loc => {
            this._fetchWeather(loc, (data, err) => {
                if (err || !data) {
                    hasError = true;
                } else {
                    this._cache[loc] = Object.assign({ time: Date.now() }, data);
                }

                pending--;
                if (pending === 0) {
                    if (hasError && Object.keys(this._cache).length === 0) {
                        this._showError('Weather unavailable');
                    } else {
                        this._showFirstAvailable();
                        this._scheduleCycle();
                    }
                }
            });
        });

        this._scheduleRefresh(refreshRate, () => this.refresh());
    }

    destroy() {
        this._clearCycle();
        super.destroy();
    }

    pause() {
        super.pause();
        this._clearCycle();
    }

    resume() {
        super.resume();
        this._scheduleCycle();
    }

    _scheduleCycle() {
        this._clearCycle();
        const config = this.tileData.config || {};
        const locations = config.locations || [''];
        if (locations.length <= 1) return;

        const intervalSec = config.transitionIntervalSec || 10;
        this._cycleTimeoutId = Mainloop.timeout_add_seconds(intervalSec, () => {
            for (let i = 0; i < locations.length; i++) {
                this._locationIndex = (this._locationIndex + 1) % locations.length;
                if (this._cache[locations[this._locationIndex]]) break;
            }
            this._displayCurrentLocation();
            return GLib.SOURCE_CONTINUE;
        });
    }

    _showFirstAvailable() {
        const locations = (this.tileData.config || {}).locations || [''];
        for (let i = 0; i < locations.length; i++) {
            if (this._cache[locations[i]]) {
                this._locationIndex = i;
                break;
            }
        }
        this._displayCurrentLocation();
    }

    _clearCycle() {
        if (this._cycleTimeoutId) {
            Mainloop.source_remove(this._cycleTimeoutId);
            this._cycleTimeoutId = null;
        }
    }

    _displayCurrentLocation() {
        const config = this.tileData.config || {};
        const locations = config.locations || [''];
        const loc = locations[this._locationIndex];
        const data = this._cache[loc];
        if (!data) return;

        const size = this._getSize();
        const card = this._buildCard(data, size.w, size.h);

        if (this._card) {
            try { this._card.destroy(); } catch (e) {}
        }
        this._viewport.remove_all_children();
        this._viewport.add_child(card);
        this._card = card;
    }

    // ---- Rendering ---------------------------------------------------------

    _iconFor(name, dark) {
        const folder = dark ? ICON_DIR + 'dark/' : ICON_DIR;
        return new Gio.FileIcon({ file: Gio.File.new_for_path(folder + name + '.png') });
    }

    _buildCard(data, w, h) {
        const radius = (this.applet.settings.tileCornerRadius !== undefined)
            ? this.applet.settings.tileCornerRadius : 0;

        const root = new St.BoxLayout({
            vertical: false,
            reactive: false,
            x_expand: true,
            y_expand: true,
            style: `background-color: #0B0B0B; border-radius: ${radius}px; padding: 6px;`
        });
        root.set_size(w, h);

        root.add_child(this._buildCurrentPanel(data));
        root.add_child(this._buildForecastPanel(data));

        return root;
    }

    _paletteFor(data) {
        let bucket = 'night';
        if (data.isDay) {
            if (data.hour >= 5 && data.hour < 7) bucket = 'dawn';
            else if (data.hour >= 17 && data.hour < 19) bucket = 'dusk';
            else bucket = 'day';
        }
        const table = PALETTES[bucket] || PALETTES.day;
        const colors = table[weatherGroup(data.code)] || table.clear;
        return { bg: colors.bg, fg: colors.fg, night: bucket === 'night' };
    }

    _buildCurrentPanel(data) {
        const palette = this._paletteFor(data);

        const panel = new St.BoxLayout({
            vertical: true,
            x_expand: true,
            y_expand: true,
            style: `background-color: ${palette.bg}; border-radius: 16px; padding: 10px 12px;`
        });

        const condRow = new St.BoxLayout({ vertical: false, style: 'spacing: 6px;' });
        panel.add_child(condRow);

        condRow.add_child(new St.Icon({
            gicon: this._iconFor(data.icon, !palette.night),
            icon_size: 20,
            y_align: Clutter.ActorAlign.CENTER
        }));

        const condLabel = new St.Label({
            text: data.condition || '',
            y_align: Clutter.ActorAlign.CENTER,
            style: `color: ${palette.fg}; font-size: 12px; font-weight: 700; font-family: "Inter", sans-serif;`
        });
        condLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        condLabel.clutter_text.set_line_wrap(false);
        condRow.add_child(condLabel);

        const tempLabel = new St.Label({
            text: data.temp + '°',
            style: `color: ${palette.fg}; font-size: 46px; font-weight: 700; font-family: "Inter", sans-serif; margin-top: 2px;`
        });
        panel.add_child(tempLabel);

        panel.add_child(new St.Widget({ y_expand: true }));

        const cityLabel = new St.Label({
            text: data.city || '',
            style: `color: ${palette.fg}; font-size: 13px; font-weight: 700; font-family: "Inter", sans-serif;`
        });
        cityLabel.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        cityLabel.clutter_text.set_line_wrap(false);
        panel.add_child(cityLabel);

        return panel;
    }

    _buildForecastPanel(data) {
        const panel = new St.BoxLayout({
            vertical: true,
            x_expand: false,
            y_expand: true,
            style: 'background-color: #0F0F0F; border: 1px solid rgba(255,255,255,0.07); ' +
                   'border-radius: 14px; padding: 4px 8px; margin-left: 6px;'
        });

        data.days.forEach(day => {
            const row = new St.BoxLayout({
                vertical: false,
                y_expand: true,
                style: 'spacing: 4px;'
            });
            panel.add_child(row);

            row.add_child(new St.Label({
                text: day.label,
                y_align: Clutter.ActorAlign.CENTER,
                style: 'color: #F2F2F2; font-size: 11px; font-weight: 700; font-family: "Inter", sans-serif; min-width: 32px;'
            }));

            row.add_child(new St.Icon({
                gicon: this._iconFor((WMO[day.code] || WMO[3]).icon),
                icon_size: 22,
                y_align: Clutter.ActorAlign.CENTER,
                style: 'margin: 0px 2px;'
            }));

            const low = new St.Label({
                text: String(day.min),
                y_align: Clutter.ActorAlign.CENTER,
                style: 'color: #8A8A8A; font-size: 11px; font-weight: 600; font-family: "Inter", sans-serif; min-width: 24px;'
            });
            low.clutter_text.set_x_align(Clutter.ActorAlign.END);
            row.add_child(low);

            const high = new St.Label({
                text: String(day.max),
                y_align: Clutter.ActorAlign.CENTER,
                style: 'color: #FFFFFF; font-size: 11px; font-weight: 700; font-family: "Inter", sans-serif; min-width: 24px;'
            });
            high.clutter_text.set_x_align(Clutter.ActorAlign.END);
            row.add_child(high);
        });

        return panel;
    }

    // ---- Data fetching -----------------------------------------------------

    _fetchWeather(location, callback) {
        const loc = (location || '').trim();

        if (!loc) {
            const url = 'https://ipwho.is/?fields=success,city,latitude,longitude';
            this._httpJSON(url, (ip, err) => {
                if (!err && ip && ip.success !== false && ip.latitude) {
                    this._fetchForecast(ip.latitude, ip.longitude, ip.city, callback);
                    return;
                }
                this._httpJSON('https://ipapi.co/json/', (fallback, err2) => {
                    if (err2 || !fallback || !fallback.latitude) {
                        callback(null, err2 || new Error('Location unavailable'));
                        return;
                    }
                    this._fetchForecast(fallback.latitude, fallback.longitude, fallback.city, callback);
                });
            });
            return;
        }

        const url = 'https://geocoding-api.open-meteo.com/v1/search?name=' +
            encodeURIComponent(loc) + '&count=1&language=en&format=json';

        this._httpJSON(url, (geo, err) => {
            const place = geo && geo.results && geo.results[0];
            if (err || !place) {
                callback(null, err || new Error('Location not found'));
                return;
            }
            this._fetchForecast(place.latitude, place.longitude, place.name, callback);
        });
    }

    _fetchForecast(lat, lon, city, callback) {
        const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + lat +
            '&longitude=' + lon +
            '&current=temperature_2m,weather_code,is_day' +
            '&daily=weather_code,temperature_2m_max,temperature_2m_min' +
            '&timezone=auto&forecast_days=5';

        this._httpJSON(url, (json, err) => {
            if (err || !json || !json.current || !json.daily) {
                callback(null, err || new Error('Forecast unavailable'));
                return;
            }

            const currentTime = json.current.time || '';
            const hour = currentTime.length >= 13 ? parseInt(currentTime.slice(11, 13), 10) : new Date().getHours();
            const isDay = json.current.is_day !== 0;
            const info = weatherInfo(json.current.weather_code, isDay);
            const times = json.daily.time || [];
            const codes = json.daily.weather_code || [];
            const mins = json.daily.temperature_2m_min || [];
            const maxs = json.daily.temperature_2m_max || [];

            const days = [];
            for (let i = 0; i < Math.min(5, times.length); i++) {
                const p = times[i].split('-');
                const date = new Date(parseInt(p[0]), parseInt(p[1]) - 1, parseInt(p[2]));
                days.push({
                    label: date.toLocaleDateString('en-US', { weekday: 'short' }),
                    code: codes[i],
                    min: Math.round(mins[i]),
                    max: Math.round(maxs[i]),
                });
            }

            callback({
                temp: Math.round(json.current.temperature_2m),
                condition: info.text,
                icon: info.icon,
                city: city || 'Local',
                code: json.current.weather_code,
                isDay: isDay,
                hour: hour,
                days: days,
            }, null);
        });
    }

    _httpJSON(url, callback) {
        this._spawnAsync(['curl', '-s', '--max-time', '12', url], (stdout, err) => {
            if (err || !stdout || !stdout.trim()) {
                callback(null, err || new Error('Request failed'));
                return;
            }
            try {
                callback(JSON.parse(stdout), null);
            } catch (e) {
                callback(null, e);
            }
        });
    }
}

module.exports = WeatherForecastWidget;
