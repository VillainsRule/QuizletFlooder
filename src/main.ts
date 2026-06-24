import WebSocket from 'ws';
import Enquirer from 'enquirer';

import wafFetch from './waf/fetch';

const e = new Enquirer();

let { code, botName, botQuantity } = await e.prompt([
    { type: 'input', name: 'code', message: 'game code?' },
    { type: 'input', name: 'botName', message: 'bot name?' },
    { type: 'numeral', name: 'botQuantity', message: 'number of bots?' }
]) as { code: string, botName: string, botQuantity: number };

code = code.replaceAll('-', '').toUpperCase();

console.log(`joining game ${code} with ${botQuantity} bots named ${botName}...`);

const infoReq = await wafFetch('https://quizlet.com/webapi/3.8/multiplayer/game-instance?gameCode=' + code);
const infoText = infoReq.text();

if (!infoText.startsWith('{')) console.log('quizlet may have patched this; infoText:', infoText);

const info = JSON.parse(infoText);

const cfbm = infoReq.cookies.find(e => e.startsWith('__cf_bm='));
if (!cfbm) {
    console.error('quizlet may have patched this; no __cf_bm');
    process.exit(1);
}

for (let i = 0; i < botQuantity; i++) {
    (async () => {
        const liveReq = await wafFetch('https://quizlet.com/live/' + code, { headers: { cookie: cfbm } });
        const liveText = liveReq.text();

        const mpToken = liveText.match(/multiplayerToken":"([^"]*)"/)?.[1];
        if (!mpToken) return console.log('quizlet may have patched this; liveText:', liveText);

        const sioReq = await wafFetch(`https://mp.quizlet.com/${info.gameInstance.serverBasePath}/games/socket/?gameId=${code}&token=${mpToken}&EIO=4&transport=polling`);
        const sioText = sioReq.text();

        const sid = sioText.match(/"sid":"([^"]*)"/)?.[1];
        if (!sid) return console.log('quizlet may have patched this; sioText:', sioText);

        const ws = new WebSocket(`wss://mp.quizlet.com/${info.gameInstance.serverBasePath}/games/socket/?gameId=${code}&token=${mpToken}&EIO=4&transport=websocket&sid=${sid}`, {
            headers: {
                'io': sid,
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Safari/537.36'
            }
        });

        ws.onopen = () => ws.send('2probe');

        ws.onmessage = (msg) => {
            if (msg.data === '3probe') {
                ws.send('5');
                ws.send('40');
            }

            if (msg.data.toString().startsWith('42["current-game-state-and-set')) {
                ws.send(`420["gamehub.player-join-game",{"username":"${botName} ${Math.random().toString().slice(2, 5)}","image":null}]`);
                console.log(`bot ${i} connected`);
            }
        }
    })();

    if (i % 10 === 0 && !process.env.PROXY) await new Promise(res => setTimeout(res, 3000));
}