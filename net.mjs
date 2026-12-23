// Online play. The host's browser runs the game; up to three guests send actions and receive state.
// Default transport is PeerJS (WebRTC data channel, no game server needed).
// "?transport=bc" switches to BroadcastChannel so two tabs on one machine can play (used for testing).

const PEER_SCRIPTS = [
  "https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js",
  "https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js"
];
const ID_PREFIX = "nflad-";
const PING_MS = 4000;
const STALE_MS = 13000;
const CONNECT_MS = 12000;

let peerLoad = null;
// The PeerJS browser bundle exposes the class as window.Peer and/or window.peerjs.Peer depending on version.
function peerClass() {
  if (typeof window === "undefined") return null;
  return window.Peer || window.peerjs?.Peer || window.peerjs?.default || null;
}
function loadPeerJs() {
  if (peerClass()) return Promise.resolve(peerClass());
  if (peerLoad) return peerLoad;
  peerLoad = new Promise((resolve, reject) => {
    const tryAt = (i) => {
      if (i >= PEER_SCRIPTS.length) {
        peerLoad = null;
        reject(new Error("Couldn't load the online play library. Check your connection."));
        return;
      }
      const s = document.createElement("script");
      s.src = PEER_SCRIPTS[i];
      s.async = true;
      s.crossOrigin = "anonymous";
      s.onload = () => (peerClass() ? resolve(peerClass()) : tryAt(i + 1));
      s.onerror = () => {
        s.remove();
        tryAt(i + 1);
      };
      document.head.appendChild(s);
    };
    tryAt(0);
  });
  return peerLoad;
}

export function makeRoomId() {
  const chars = "abcdefghjkmnpqrstuvwxyz23456789";
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

function transportKind() {
  try {
    return new URLSearchParams(location.search).get("transport") === "bc" ? "bc" : "peer";
  } catch (_e) {
    return "peer";
  }
}

// A link wraps the live connections: send() (to everyone on the other side), sendTo(id, msg) for one
// guest (host only), plus onMessage(msg, fromId) / onStatus callbacks.
class Link {
  constructor() {
    this.handlers = { message: () => {}, status: () => {} };
    this.lastSeen = 0;
    this.pinger = null;
    this.seen = new Map(); // host only: guest id -> last time we heard from them
    this.gone = new Set(); // host only: guests we reported as gone
  }
  on(evt, fn) {
    this.handlers[evt] = fn;
    return this;
  }
  emitStatus(status, detail) {
    this.status = status;
    this.handlers.status(status, detail);
  }
  receive(msg, from) {
    this.lastSeen = Date.now();
    if (from) {
      // Someone we haven't met (say, this page just reloaded): the game asks them to say hello.
      if (!this.seen.has(from) && msg?.t === "ping") this.handlers.message({ t: "_new" }, from);
      this.seen.set(from, this.lastSeen);
      // A phone that was asleep starts talking again on the same connection.
      if (this.gone.delete(from)) this.handlers.message({ t: "_back" }, from);
    }
    if (this.status !== "connected") this.emitStatus("connected");
    if (msg && msg.t === "ping") return;
    this.handlers.message(msg, from);
  }
  startPing() {
    clearInterval(this.pinger);
    this.lastSeen = Date.now();
    this.pinger = setInterval(() => {
      this.send({ t: "ping" });
      const now = Date.now();
      // A closed tab or a dead phone doesn't always send a goodbye, so silence counts as leaving.
      for (const [id, at] of this.seen) if (now - at > STALE_MS) this.markGone(id);
      if (this.status === "connected" && now - this.lastSeen > STALE_MS) {
        this.emitStatus("waiting", "The other players went quiet…");
        this.reconnect?.();
      }
    }, PING_MS);
  }
  stopPing() {
    clearInterval(this.pinger);
  }
  markGone(id) {
    if (!this.seen.delete(id)) return;
    this.gone.add(id);
    this.handlers.message({ t: "_gone" }, id);
  }
}

// ---------- BroadcastChannel transport (same-machine testing) ----------
class BcHost extends Link {
  constructor(roomId) {
    super();
    this.ch = new BroadcastChannel(`nflad-${roomId}`);
    this.ch.onmessage = (e) => e.data?.to === "host" && this.receive(e.data.msg, String(e.data.from || ""));
    setTimeout(() => this.emitStatus("waiting"), 0);
    this.startPing();
  }
  send(msg) {
    this.ch.postMessage({ to: "guest", msg });
  }
  sendTo(id, msg) {
    this.ch.postMessage({ to: "guest", only: id, msg });
  }
  close() {
    this.stopPing();
    this.ch.close();
  }
}
class BcGuest extends Link {
  constructor(roomId) {
    super();
    this.ch = new BroadcastChannel(`nflad-${roomId}`);
    this.id = makeRoomId();
    this.ch.onmessage = (e) => e.data?.to === "guest" && (!e.data.only || e.data.only === this.id) && this.receive(e.data.msg);
    setTimeout(() => this.emitStatus("open"), 0);
    this.startPing();
  }
  send(msg) {
    this.ch.postMessage({ to: "host", from: this.id, msg });
    return true;
  }
  close() {
    this.stopPing();
    this.ch.close();
  }
}

// ---------- PeerJS transport ----------
class PeerHost extends Link {
  constructor(roomId) {
    super();
    this.roomId = roomId;
    this.conns = new Map(); // guest peer id -> connection
    this.retries = 0;
    this.start();
  }
  async start() {
    this.emitStatus("starting");
    let Peer;
    try {
      Peer = await loadPeerJs();
    } catch (error) {
      this.emitStatus("error", error.message);
      this.retryTimer = setTimeout(() => this.start(), 5000);
      return;
    }
    if (this.closed) return;
    this.peer = new Peer(ID_PREFIX + this.roomId, { debug: 0 });
    this.peer.on("open", () => {
      this.retries = 0;
      this.emitStatus("waiting");
      this.startPing();
    });
    this.peer.on("connection", (conn) => {
      const old = this.conns.get(conn.peer);
      if (old && old !== conn) old.close();
      this.conns.set(conn.peer, conn);
      conn.on("data", (msg) => this.receive(msg, conn.peer));
      conn.on("close", () => {
        if (this.conns.get(conn.peer) !== conn) return;
        this.conns.delete(conn.peer);
        this.markGone(conn.peer);
        if (!this.conns.size) this.emitStatus("waiting", "Everyone disconnected. They can reopen the link to rejoin.");
      });
    });
    this.peer.on("disconnected", () => rejoinServer(this));
    this.peer.on("error", (err) => {
      if (err.type === "unavailable-id" && this.retries < 6) {
        // Happens after a refresh while the old session is still registered. Try again shortly.
        this.retries += 1;
        this.peer.destroy();
        this.retryTimer = setTimeout(() => !this.closed && this.start(), 2500);
        return;
      }
      if (err.type === "peer-unavailable") return;
      this.emitStatus("error", friendlyPeerError(err));
    });
  }
  send(msg) {
    for (const conn of this.conns.values()) if (conn.open) conn.send(msg);
  }
  sendTo(id, msg) {
    const conn = this.conns.get(id);
    if (conn && conn.open) conn.send(msg);
  }
  close() {
    this.closed = true;
    this.stopPing();
    clearTimeout(this.retryTimer);
    this.peer?.destroy();
  }
}

class PeerGuest extends Link {
  constructor(roomId) {
    super();
    this.roomId = roomId;
    this.closed = false;
    this.start();
  }
  async start() {
    this.emitStatus("starting");
    let Peer;
    try {
      Peer = await loadPeerJs();
    } catch (error) {
      this.emitStatus("error", error.message);
      this.retryTimer = setTimeout(() => this.start(), 5000);
      return;
    }
    if (this.closed) return;
    this.peer = new Peer({ debug: 0 });
    this.peer.on("open", () => this.connect());
    this.peer.on("error", (err) => {
      if (err.type === "peer-unavailable") {
        this.emitStatus("error", "That challenge isn't live. The challenger needs to keep the game page open.");
        this.retryLater();
        return;
      }
      this.emitStatus("error", friendlyPeerError(err));
    });
    this.peer.on("disconnected", () => rejoinServer(this));
  }
  connect() {
    if (this.closed) return;
    clearTimeout(this.retryTimer);
    if (!this.peer || this.peer.destroyed) {
      this.start();
      return;
    }
    const conn = this.peer.connect(ID_PREFIX + this.roomId, { reliable: true });
    if (!conn) {
      this.retryLater();
      return;
    }
    this.conn = conn;
    // Some networks never answer and never fail either: give up on this attempt and start another.
    this.retryTimer = setTimeout(() => {
      if (this.conn === conn && !conn.open) {
        this.emitStatus("error", "Couldn't reach the host yet. Trying again…");
        this.reconnect();
      }
    }, CONNECT_MS);
    conn.on("open", () => {
      clearTimeout(this.retryTimer);
      this.emitStatus("open");
      this.startPing();
    });
    conn.on("data", (msg) => this.receive(msg));
    conn.on("close", () => {
      if (this.conn !== conn || this.closed) return;
      this.emitStatus("waiting", "Connection lost. Reconnecting…");
      this.retryLater();
    });
  }
  reconnect() {
    const old = this.conn;
    this.conn = null;
    old?.close();
    this.retryLater();
  }
  retryLater() {
    clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => this.connect(), 3000);
  }
  // False means it wasn't sent, so the page can say so instead of losing a move.
  send(msg) {
    if (!this.conn || !this.conn.open) return false;
    this.conn.send(msg);
    return true;
  }
  close() {
    this.closed = true;
    this.stopPing();
    clearTimeout(this.retryTimer);
    this.peer?.destroy();
  }
}

// Lost the matchmaking server (not the other players): sign back in once the network allows it.
function rejoinServer(link) {
  if (link.closed) return;
  setTimeout(() => {
    if (link.closed || !link.peer || link.peer.destroyed || !link.peer.disconnected) return;
    try {
      link.peer.reconnect();
    } catch (_e) {
      /* the next "disconnected" event tries again */
    }
  }, 1500);
}

function friendlyPeerError(err) {
  const map = {
    "browser-incompatible": "This browser can't do online play. Try Chrome, Safari or Firefox.",
    network: "Lost connection to the matchmaking server. Check your connection.",
    "server-error": "The matchmaking server is unavailable. Try again in a minute.",
    "socket-error": "Lost connection to the matchmaking server.",
    "webrtc": "Couldn't open a direct connection between your devices."
  };
  return map[err?.type] || "Online connection problem. Try again.";
}

export function hostRoom(roomId) {
  return transportKind() === "bc" ? new BcHost(roomId) : new PeerHost(roomId);
}
export function joinRoom(roomId) {
  return transportKind() === "bc" ? new BcGuest(roomId) : new PeerGuest(roomId);
}
