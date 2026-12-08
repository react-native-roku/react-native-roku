// A fake Roku for the lab's tests: ECP (active-app, device-info, media-player,
// keypress, launch, app-ui), a digest-protected developer installer and a
// debug console. The channel it runs is a focus graph:
//
//   graph = { start: "profile:0", moves: { "profile:0": { Right: ["profile:1", 30] } } }
//
// A key with an entry moves focus to the named control after that many
// milliseconds; any other key does nothing. Keys are dropped until the channel
// has logged RNR_HOST_READY, as on a device. `app-ui` shows the focus chain the
// way a Roku does: the focused control and its ancestors carry focused="true".
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { createServer as createTcpServer } from "node:net";

export const PASSWORD = "fixture-password";
const md5 = (value) => createHash("md5").update(value).digest("hex");
export { md5 };

export async function startFakeRoku({
  graph,
  titles,
  installedZip,
  initialApp = "home",
  readyDelayMs = 20,
  // Called with each key the channel accepts; may write console lines.
  onAcceptedKey = () => {},
  focusQueryDelayMs = 0,
  mediaPlayer = () => '<player state="close" error="false"/>',
  // The title of an installed archive that is not in `titles` (a patched copy of the channel).
  fallbackTitle = "Unknown",
}) {
  const state = {
    installed: installedZip ? { md5: md5(installedZip), size: installedZip.length } : null,
    active: initialApp,
    focus: graph.start,
    ready: initialApp === "dev",
    launches: 0,
    installs: 0,
    keys: [],
    refusedKeys: [],
    droppedKeys: [],
    terminated: 0,
    queries: 0,
  };
  const consoles = new Set();
  const consoleServer = createTcpServer((socket) => {
    consoles.add(socket);
    socket.on("close", () => consoles.delete(socket));
  });
  const writeConsole = (line) => {
    for (const socket of consoles) socket.write(line + "\n");
  };
  const timers = new Set();
  const later = (ms, action) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      action();
    }, ms);
    timers.add(timer);
  };
  const start = (delayMs) => {
    const launch = ++state.launches;
    state.active = "dev";
    state.focus = graph.start;
    state.ready = false;
    const ready = () => {
      if (state.launches !== launch || state.active !== "dev") return;
      state.ready = true;
      writeConsole('[TS]: RNR_HOST_READY {"application":"Fixture"}');
    };
    if (delayMs === 0) ready();
    else later(delayMs, ready);
  };
  const title = () => titles?.[state.installed?.md5] ?? fallbackTitle;
  const tree = () => {
    if (state.active !== "dev") return "<app-ui/>";
    const name = encodeURIComponent(state.focus);
    return (
      `<app-ui><status>OK</status><topscreen><plugin id="dev" name="${title()}"/>` +
      `<screen type="SGScreen" focused="false"><Scene focused="true" focusable="true">` +
      `<Group name="reactRoot" focused="true"><RenderableNode name="_roku-r_1_" focused="true">` +
      `<Rectangle name="decoration" color="#000000ff"/>` +
      `<RenderableNode name="${name}" focused="true" focusable="true"/>` +
      `</RenderableNode></Group></Scene></screen></topscreen></app-ui>`
    );
  };
  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    const path = new URL(request.url, "http://fake").pathname;
    const send = (text, status = 200, type = "text/xml") =>
      response.writeHead(status, { "Content-Type": type }).end(text);
    if (path === "/query/device-info")
      return send(
        "<device-info><serial-number>FAKE12345678</serial-number><model-number>4850X</model-number>" +
          "<model-name>Roku Ultra</model-name><software-version>15.0.4</software-version>" +
          "<developer-enabled>true</developer-enabled></device-info>",
      );
    if (path === "/query/media-player") return send(mediaPlayer(state));
    if (path === "/query/active-app")
      return send(
        state.active === "dev"
          ? `<active-app><app id="dev" type="appl">${title()}</app></active-app>`
          : "<active-app><app>Roku</app></active-app>",
      );
    if (path === "/query/app-ui") {
      state.queries++;
      if (focusQueryDelayMs) await new Promise((done) => setTimeout(done, focusQueryDelayMs));
      return send(tree());
    }
    if (path === "/launch/dev") {
      start(readyDelayMs);
      return send("");
    }
    if (path === "/exit-app/dev/true") {
      const running = state.active === "dev";
      state.active = "home";
      state.terminated++;
      return send("", running ? 200 : 404);
    }
    if (path.startsWith("/keypress/")) {
      const key = path.slice("/keypress/".length);
      state.keys.push({ key, focus: state.focus, at: Date.now() });
      if (key === "Home") {
        state.active = "home";
        return send("");
      }
      if (state.active !== "dev") return send("");
      if (!state.ready) {
        state.droppedKeys.push(key);
        return send("");
      }
      const move = graph.moves[state.focus]?.[key];
      if (!move) {
        state.refusedKeys.push({ key, focus: state.focus });
        return send("");
      }
      const [target, delay] = move;
      onAcceptedKey({ key, from: state.focus, to: target, writeConsole });
      later(delay, () => {
        state.focus = target;
      });
      return send("");
    }
    // Everything else is the developer installer, which needs digest auth.
    const header = request.headers.authorization;
    if (!header)
      return response
        .writeHead(401, {
          "WWW-Authenticate": 'Digest realm="rokudev", nonce="fixture", qop="auth", algorithm=MD5',
        })
        .end();
    const fields = Object.fromEntries(
      [...header.matchAll(/(\w+)=(?:"([^"]*)"|([^, ]+))/g)].map((m) => [m[1], m[2] ?? m[3]]),
    );
    const expected = md5(
      `${md5(`rokudev:rokudev:${PASSWORD}`)}:fixture:${fields.nc}:${fields.cnonce}:auth:${md5(`${request.method}:${fields.uri}`)}`,
    );
    if (fields.response !== expected) return send("bad credentials", 401);
    if (path === "/plugin_install" && request.method === "POST") {
      const form = await new Response(body, {
        headers: { "Content-Type": request.headers["content-type"] },
      }).formData();
      const archive = Buffer.from(await form.get("archive").arrayBuffer());
      // As on a Roku, uploading what is already installed neither restarts nor launches it.
      if (state.installed?.md5 === md5(archive))
        return send(
          "<html>Identical to previous version -- not replacing.</html>",
          200,
          "text/html",
        );
      state.installed = { md5: md5(archive), size: archive.length };
      state.installs++;
      start(0);
      return send("<html>Install Success.</html>", 200, "text/html");
    }
    if (path === "/plugin_install")
      return send(
        state.installed
          ? `<html>Currently Installed Application: ${state.installed.md5} zip file (${state.installed.size.toLocaleString("en-US")} bytes)</html>`
          : "<html>No application installed</html>",
        200,
        "text/html",
      );
    return send("not found", 404);
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  await new Promise((done) => consoleServer.listen(0, "127.0.0.1", done));
  return {
    state,
    ports: {
      ecpPort: server.address().port,
      installerPort: server.address().port,
      consolePort: consoleServer.address().port,
    },
    writeConsole,
    async close() {
      for (const timer of timers) clearTimeout(timer);
      for (const socket of consoles) socket.destroy();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await new Promise((done) => consoleServer.close(done));
    },
  };
}
