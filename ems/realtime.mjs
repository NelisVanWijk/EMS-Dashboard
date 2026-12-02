// One authenticated Home Assistant subscription shared by dashboard viewers.
export class HomeAssistantStream {
  constructor({
    url,
    token,
    onChange = () => {},
    onStatus = () => {},
    Socket = WebSocket,
  }) {
    Object.assign(this, { url, token, onChange, onStatus, Socket });
    this.states = new Map();
    this.ready = false;
    this.stopped = true;
    this.retry = 1000;
  }
  start() {
    this.stopped = false;
    this.connect();
  }
  setReady(value) {
    this.ready = value;
    this.onStatus(value);
  }
  connect() {
    if (this.stopped) return;
    const socket = new this.Socket(this.url);
    this.socket = socket;
    const buffered = [];
    let snapshot = false;
    const deadline = setTimeout(() => socket.close(), 15000);
    deadline.unref?.();
    const send = (message) => socket.send(JSON.stringify(message));
    socket.onmessage = (event) => {
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.type === "auth_required")
        send({ type: "auth", access_token: this.token });
      if (message.type === "auth_invalid") socket.close();
      if (message.type === "auth_ok")
        send({ id: 1, type: "subscribe_events", event_type: "state_changed" });
      if (message.id === 1 && message.type === "result") {
        if (!message.success) {
          socket.close();
          return;
        }
        send({ id: 2, type: "get_states" });
      }
      if (message.id === 2 && message.type === "result") {
        if (!message.success || !Array.isArray(message.result)) {
          socket.close();
          return;
        }
        this.states = new Map(
          message.result.map((state) => [state.entity_id, state]),
        );
        for (const data of buffered) this.apply(data);
        buffered.length = 0;
        snapshot = true;
        clearTimeout(deadline);
        this.retry = 1000;
        this.setReady(true);
        this.onChange(null);
        this.ping = setInterval(() => {
          send({ id: 3, type: "ping" });
          this.pongDeadline = setTimeout(() => socket.close(), 10000);
          this.pongDeadline.unref?.();
        }, 30000);
        this.ping.unref?.();
      }
      if (message.type === "pong") {
        clearTimeout(this.pongDeadline);
      }
      if (
        message.type === "event" &&
        message.event?.event_type === "state_changed"
      ) {
        const data = message.event.data;
        if (!snapshot) buffered.push(data);
        else {
          this.apply(data);
          this.onChange(data.entity_id);
        }
      }
    };
    socket.onerror = () => socket.close();
    socket.onclose = () => {
      clearTimeout(deadline);
      clearInterval(this.ping);
      clearTimeout(this.pongDeadline);
      this.setReady(false);
      if (!this.stopped) {
        this.reconnect = setTimeout(() => this.connect(), this.retry);
        this.reconnect.unref?.();
        this.retry = Math.min(this.retry * 2, 30000);
      }
    };
  }
  apply(data) {
    if (data?.new_state) this.states.set(data.entity_id, data.new_state);
    else if (data?.entity_id) this.states.delete(data.entity_id);
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.reconnect);
    clearInterval(this.ping);
    clearTimeout(this.pongDeadline);
    this.socket?.close();
  }
}
