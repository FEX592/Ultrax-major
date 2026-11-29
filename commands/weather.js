const axios = require('axios');

const { box, errorBox } = require('../lib/styleBox');
const { createCanvas, renderCard } = require('../lib/canvasRender');
const { cardScheme, cardAccent, drawTerminalBackground, drawWindowChrome, drawCursorLine } = require('../lib/cyberTheme');

const CONDITION_EMOJI = {
    Clear: '☀️', Clouds: '☁️', Rain: '🌧️', Drizzle: '🌦️',
    Thunderstorm: '⛈️', Snow: '❄️', Mist: '🌫️', Fog: '🌫️',
    Haze: '🌫️', Smoke: '🌫️', Dust: '🌪️', Sand: '🌪️', Tornado: '🌪️',
};

// Falls back to the plain text box on any failure.
async function renderWeatherCard(city, tempC, description, main, feelsLikeC, humidity) {
    const width = 720, height = 420;
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const s = cardScheme('weather');
    const cyan = cardAccent('weatherAlt');

    drawTerminalBackground(ctx, width, height, s);
    const barH = drawWindowChrome(ctx, width, height, s, `weather --query "${city}"`);

    ctx.textAlign = 'center';
    ctx.font = '15px monospace';
    ctx.fillStyle = s.dim;
    ctx.fillText('[OK] 200 — response received', width / 2, barH + 34);

    // Icon on the left, stats stacked on the right — a scannable split
    // instead of everything stacked and centered.
    const iconCx = width * 0.26, midY = barH + (height - barH) / 2 + 10;
    ctx.font = '100px sans-serif';
    ctx.fillText(CONDITION_EMOJI[main] || '⛅', iconCx, midY + 24);

    const textX = width * 0.52;
    ctx.textAlign = 'left';
    ctx.font = 'bold 24px monospace';
    ctx.fillStyle = s.fg;
    ctx.fillText(city.toUpperCase(), textX, midY - 78);

    ctx.font = 'bold 62px monospace';
    ctx.fillStyle = s.accent;
    ctx.fillText(`${Math.round(tempC)}°C`, textX, midY - 8);

    ctx.font = '19px monospace';
    ctx.fillStyle = s.dim;
    const capitalized = description.charAt(0).toUpperCase() + description.slice(1);
    ctx.fillText(`// ${capitalized}`, textX, midY + 26);

    if (feelsLikeC != null || humidity != null) {
        ctx.font = '17px monospace';
        ctx.fillStyle = cyan;
        const bits = [];
        if (feelsLikeC != null) bits.push(`feels like ${Math.round(feelsLikeC)}°C`);
        if (humidity != null) bits.push(`humidity ${humidity}%`);
        ctx.fillText(bits.join('  ·  '), textX, midY + 56);
    }

    drawCursorLine(ctx, 30, height - 24, s, 'weather');
    return canvas.encode('png');
}

module.exports = async function (sock, chatId, message, city) {
    try {
        const apiKey = process.env.OPENWEATHER_API_KEY;
        if (!apiKey) {
            await sock.sendMessage(chatId, { text: errorBox('Weather lookup is not configured. Set OPENWEATHER_API_KEY in the runtime environment.') }, { quoted: message });
            return;
        }
        const response = await axios.get(`https://api.openweathermap.org/data/2.5/weather?q=${city}&appid=${apiKey}&units=metric`);
        const weather = response.data;
        const weatherText = `Weather in ${weather.name}: ${weather.weather[0].description}. Temperature: ${weather.main.temp}°C.`;
        try {
            const png = await renderCard(
                () => renderWeatherCard(weather.name, weather.main.temp, weather.weather[0].description, weather.weather[0].main, weather.main.feels_like, weather.main.humidity),
                weather.name.toUpperCase(),
                [`${Math.round(weather.main.temp)}°C`, weather.weather[0].description]
            );
            if (!png) throw new Error('No renderer available (canvas and Jimp fallback both failed)');
            await sock.sendMessage(chatId, { image: png, caption: weatherText }, { quoted: message });
        } catch (err) {
            console.error('[weather] Card render failed, falling back to text:', err.message);
            await sock.sendMessage(chatId, { text: box('Weather', weatherText, '⛅') }, { quoted: message });
        }
    } catch (error) {
        console.error('Error fetching weather:', error);
        await sock.sendMessage(chatId, { text: errorBox('Sorry, I could not fetch the weather right now.') }, { quoted: message } );
    }
};
