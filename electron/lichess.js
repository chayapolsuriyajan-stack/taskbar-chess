// Lichess Board API client — runs in the Electron main process so the OAuth
// token never enters the renderer (and to avoid browser CORS on the API).
//
// Auth: OAuth2 with PKCE ("Log in with Lichess"). We open the user's real
// browser to authorize (their password is never seen by this app), capture the
// redirect on a loopback server, and exchange the code for a token stored
// encrypted at rest via Electron safeStorage.
//
// Play: create a public seek (random-opponent quick pairing), then relay moves
// over the Board API while streaming the game state back to the renderer.
// Note: Electron's MAIN process does not expose a global `fetch` — we use
// `net.fetch` (Chromium's network stack, Fetch-API compatible, supports
// streaming bodies and AbortSignal).
const { shell, safeStorage, net } = require('electron');
const crypto = require('crypto');
const http = require('http');

const LICHESS = 'https://lichess.org';
const CLIENT_ID = 'taskbar-chess';
const SCOPE = 'board:play';

function base64url(buf) {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

class LichessClient {
  constructor(store, getWindow) {
    this.store = store;
    this.getWindow = getWindow; // () => BrowserWindow | null
    // NB: token is loaded lazily via _ensureToken() — safeStorage isn't
    // available until app.whenReady(), and this is constructed before then.
    this.token = null;
    this.username = store.get('lichessUsername') || null;

    this.eventAbort = null;
    this.gameAbort = null;
    this.seekAbort = null;
    this.currentGameId = null;
    this._myColor = 'white';
  }

  // --- token persistence (encrypted when possible) ---
  _loadToken() {
    const enc = this.store.get('lichessToken');
    if (!enc || !enc.data) return null;
    try {
      if (enc.encrypted && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(enc.data, 'base64'));
      }
      return enc.encrypted ? null : enc.data;
    } catch (e) {
      return null;
    }
  }

  _saveToken(token) {
    this.token = token;
    if (safeStorage.isEncryptionAvailable()) {
      this.store.set('lichessToken', {
        encrypted: true,
        data: safeStorage.encryptString(token).toString('base64')
      });
    } else {
      this.store.set('lichessToken', { encrypted: false, data: token });
    }
  }

  _headers() {
    return { Authorization: `Bearer ${this.token}` };
  }

  _send(channel, data) {
    const w = this.getWindow();
    if (w && !w.isDestroyed()) w.webContents.send(channel, data);
  }

  // Load the stored token on first access after the app is ready.
  _ensureToken() {
    if (!this.token) this.token = this._loadToken();
    return this.token;
  }

  status() {
    this._ensureToken();
    return { loggedIn: !!this.token, username: this.username };
  }

  // Resume listening for games if we already have a token (call after window is ready).
  resume() {
    this._ensureToken();
    if (this.token) this.startEventStream();
  }

  async logout() {
    if (this.token) {
      net.fetch(`${LICHESS}/api/token`, {
        method: 'DELETE',
        headers: this._headers()
      }).catch(() => {});
    }
    this._stopEventStream();
    this.token = null;
    this.username = null;
    this.store.delete('lichessToken');
    this.store.delete('lichessUsername');
    return { loggedIn: false };
  }

  // --- OAuth2 PKCE ---
  async login() {
    const verifier = base64url(crypto.randomBytes(32));
    const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
    const state = base64url(crypto.randomBytes(16));

    const { server, port, waitForCode } = await this._startLoopback(state);
    const redirectUri = `http://localhost:${port}/callback`;

    const authUrl = `${LICHESS}/oauth?` + new URLSearchParams({
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: redirectUri,
      scope: SCOPE,
      code_challenge_method: 'S256',
      code_challenge: challenge,
      state
    }).toString();

    await shell.openExternal(authUrl);

    let code;
    try {
      code = await waitForCode;
    } finally {
      server.close();
    }

    const res = await net.fetch(`${LICHESS}/api/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
        client_id: CLIENT_ID
      }).toString()
    });
    if (!res.ok) throw new Error(`Token exchange failed (${res.status})`);
    const data = await res.json();
    this._saveToken(data.access_token);

    const me = await net.fetch(`${LICHESS}/api/account`, { headers: this._headers() });
    if (me.ok) {
      const acc = await me.json();
      this.username = acc.username;
      this.store.set('lichessUsername', this.username);
    }

    this.startEventStream();
    return { loggedIn: true, username: this.username };
  }

  _startLoopback(expectedState) {
    return new Promise((resolve) => {
      let resolveCode, rejectCode;
      const waitForCode = new Promise((res, rej) => {
        resolveCode = res;
        rejectCode = rej;
      });
      const server = http.createServer((req, res) => {
        const url = new URL(req.url, 'http://localhost');
        if (url.pathname !== '/callback') {
          res.writeHead(404);
          res.end();
          return;
        }
        const code = url.searchParams.get('code');
        const state = url.searchParams.get('state');
        const err = url.searchParams.get('error');
        res.writeHead(200, { 'Content-Type': 'text/html' });
        res.end(
          '<html><body style="font-family:sans-serif;background:#161512;color:#bababa;text-align:center;padding-top:60px">' +
          '<h2>Taskbar Chess</h2><p>Login complete — you can close this tab and return to the app.</p></body></html>'
        );
        if (err) return rejectCode(new Error(err));
        if (state !== expectedState) return rejectCode(new Error('OAuth state mismatch'));
        if (!code) return rejectCode(new Error('No authorization code returned'));
        resolveCode(code);
      });
      server.listen(0, '127.0.0.1', () => {
        resolve({ server, port: server.address().port, waitForCode });
      });
    });
  }

  // --- ndjson helpers ---
  async _consumeNdjson(response, onLine) {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim();
        buffer = buffer.slice(idx + 1);
        if (line) {
          try {
            onLine(JSON.parse(line));
          } catch (e) {
            /* keep-alive blank lines / partial — ignore */
          }
        }
      }
    }
  }

  // --- incoming event stream (game starts, finishes) ---
  startEventStream() {
    if (!this.token || this.eventAbort) return;
    this.eventAbort = new AbortController();
    const signal = this.eventAbort.signal;
    (async () => {
      try {
        const res = await net.fetch(`${LICHESS}/api/stream/event`, { headers: this._headers(), signal });
        if (!res.ok || !res.body) throw new Error(`event stream ${res.status}`);
        await this._consumeNdjson(res, (ev) => this._handleEvent(ev));
      } catch (e) {
        // reconnect unless we deliberately stopped
      }
      if (this.eventAbort && !signal.aborted) {
        this.eventAbort = null;
        setTimeout(() => this.startEventStream(), 3000);
      }
    })();
  }

  _stopEventStream() {
    if (this.eventAbort) {
      this.eventAbort.abort();
      this.eventAbort = null;
    }
    this._stopGameStream();
  }

  _handleEvent(ev) {
    this._send('lichess:event', ev);
    if (ev.type === 'gameStart' && ev.game) {
      const id = ev.game.gameId || ev.game.id || ev.game.fullId;
      if (id) this.startGameStream(id);
    }
  }

  // --- per-game state stream ---
  startGameStream(gameId) {
    this._stopGameStream();
    this.currentGameId = gameId;
    this.gameAbort = new AbortController();
    const signal = this.gameAbort.signal;
    (async () => {
      try {
        const res = await net.fetch(`${LICHESS}/api/board/game/stream/${gameId}`, {
          headers: this._headers(),
          signal
        });
        if (!res.ok || !res.body) throw new Error(`game stream ${res.status}`);
        await this._consumeNdjson(res, (msg) => this._handleGameMsg(gameId, msg));
      } catch (e) {
        /* game ended or aborted */
      }
    })();
  }

  _stopGameStream() {
    if (this.gameAbort) {
      this.gameAbort.abort();
      this.gameAbort = null;
    }
  }

  _handleGameMsg(gameId, msg) {
    if (msg.type === 'gameFull') {
      const white = msg.white || {};
      const black = msg.black || {};
      const uname = (this.username || '').toLowerCase();
      const myColor =
        white.id && white.id.toLowerCase() === uname ? 'white'
        : black.id && black.id.toLowerCase() === uname ? 'black'
        : 'white';
      this._myColor = myColor;
      const st = msg.state || {};
      this._send('lichess:gameState', {
        gameId,
        kind: 'full',
        color: myColor,
        initialFen: msg.initialFen && msg.initialFen !== 'startpos' ? msg.initialFen : null,
        moves: st.moves || '',
        status: st.status || 'started',
        wtime: st.wtime,
        btime: st.btime,
        winner: st.winner,
        white: white.name || white.id || 'White',
        black: black.name || black.id || 'Black'
      });
    } else if (msg.type === 'gameState') {
      this._send('lichess:gameState', {
        gameId,
        kind: 'state',
        color: this._myColor,
        moves: msg.moves || '',
        status: msg.status || 'started',
        wtime: msg.wtime,
        btime: msg.btime,
        winner: msg.winner
      });
    }
    // chatLine / opponentGone are ignored for now
  }

  // --- seek (random opponent) ---
  async seek({ time, increment, rated }) {
    if (!this.token) throw new Error('Not logged in to Lichess');
    this.startEventStream();
    this.cancelSeek();
    this.seekAbort = new AbortController();

    const body = new URLSearchParams({
      rated: rated ? 'true' : 'false',
      time: String(time),
      increment: String(increment),
      variant: 'standard',
      color: 'random'
    }).toString();

    // The seek request stays open until we're paired; the game itself arrives
    // via the event stream, so we don't await the body here.
    net.fetch(`${LICHESS}/api/board/seek`, {
      method: 'POST',
      headers: { ...this._headers(), 'Content-Type': 'application/x-www-form-urlencoded' },
      body,
      signal: this.seekAbort.signal
    })
      .then(async (res) => {
        if (!res.ok) {
          const t = await res.text().catch(() => '');
          let msg = `Seek failed (${res.status})`;
          if (/Invalid time control/i.test(t)) {
            msg = 'Too fast for the Lichess Board API — pick a Rapid or slower time control (10+0 and up).';
          } else if (t) {
            msg += ` ${t}`;
          }
          this._send('lichess:event', { type: 'seekError', error: msg.trim() });
          return;
        }
        // Drain until paired/closed so the connection isn't buffered.
        if (res.body) {
          const reader = res.body.getReader();
          try {
            while (true) {
              const { done } = await reader.read();
              if (done) break;
            }
          } catch (e) { /* aborted */ }
        }
      })
      .catch((e) => {
        if (e.name !== 'AbortError') {
          this._send('lichess:event', { type: 'seekError', error: String(e.message || e) });
        }
      });

    return { seeking: true };
  }

  cancelSeek() {
    if (this.seekAbort) {
      this.seekAbort.abort();
      this.seekAbort = null;
    }
    return { seeking: false };
  }

  // --- gameplay actions ---
  async move(gameId, uci) {
    const res = await net.fetch(`${LICHESS}/api/board/game/${gameId}/move/${uci}`, {
      method: 'POST',
      headers: this._headers()
    });
    if (!res.ok) {
      const t = await res.text().catch(() => '');
      throw new Error(`Move rejected (${res.status}) ${t}`.trim());
    }
    return { ok: true };
  }

  async resign(gameId) {
    const res = await net.fetch(`${LICHESS}/api/board/game/${gameId}/resign`, {
      method: 'POST',
      headers: this._headers()
    });
    return { ok: res.ok };
  }
}

module.exports = { LichessClient };
