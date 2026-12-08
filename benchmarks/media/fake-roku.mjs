// A host-side test double for the few ECP endpoints video-journey.mjs uses,
// behaving like the Video.tsx fixture. It is NOT a Roku: it only lets the
// journey's own logic (focus walking, polling, seek judging, report writing)
// run on this machine. Run it with:  node fake-roku.mjs [port]
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

const ORDER = ["video-toggle", "video-forward", "video-back", "video-source-switch", "video-stop"];

export function createFakeRoku({
  title = "React Native Roku Video",
  startupMs = 1500,
  loadMs = 2000,
  seekStallMs = 900,
} = {}) {
  const s = {
    running: false,
    uiAt: 0,
    source: "hls",
    focus: 0,
    state: "none", // fixture state
    player: "none", // media-player state
    position: 0,
    lastTick: Date.now(),
    loadUntil: 0,
    stallUntil: 0,
    keys: [],
  };
  const tick = () => {
    const now = Date.now();
    if (s.running && s.state === "buffering" && now >= s.loadUntil) {
      s.state = "playing";
      s.player = "play";
    }
    if (s.state === "playing" && now >= s.stallUntil && s.running)
      s.position = Math.min(60, s.position + (now - Math.max(s.lastTick, s.stallUntil)) / 1000);
    if (s.position >= 60 && s.state === "playing") {
      s.state = "finished";
      s.player = "none";
    }
    s.lastTick = now;
  };
  const startPlaying = () => {
    s.state = "buffering";
    s.player = "startup";
    s.position = 0;
    s.loadUntil = Date.now() + loadMs;
  };
  const press = (key) => {
    s.keys.push(key);
    tick();
    if (!s.running || Date.now() < s.uiAt) return;
    if (key === "Right") s.focus = Math.min(ORDER.length - 1, s.focus + 1);
    else if (key === "Left") s.focus = Math.max(0, s.focus - 1);
    else if (key === "Back") {
      s.running = false;
      s.state = "none";
      s.player = "none";
    } else if (key === "Select") {
      const id = ORDER[s.focus];
      if (id === "video-toggle") {
        if (s.state === "playing") ((s.state = "paused"), (s.player = "pause"));
        else if (s.state === "paused") ((s.state = "playing"), (s.player = "play"));
      } else if (id === "video-forward" || id === "video-back") {
        const to = Math.max(0, Math.min(58, s.position + (id === "video-forward" ? 20 : -10)));
        s.position = to;
        s.stallUntil = Date.now() + seekStallMs;
      } else if (id === "video-source-switch") {
        s.source = s.source === "hls" ? "mp4" : "hls";
        startPlaying();
      } else if (id === "video-stop") {
        s.state = "stopped";
        s.player = "none";
      }
    }
  };
  const label = (name, text) =>
    `<Label name="${name}" rcid="0" bounds="{0, 0, 300, 40}" text="${text}" color="#ffffffff" index="0" />`;
  const appUi = () => {
    tick();
    const ready = s.running && Date.now() >= s.uiAt;
    const controls = ORDER.map(
      (id, i) =>
        `<RenderableNode children="2" name="${id}"${s.focus === i ? ' focused="true"' : ""} focusable="true" rcid="0" bounds="{0, 0, 300, 90}" index="${i}"><Rectangle rcid="0" bounds="{0, 0, 300, 90}" color="#303040ff" index="0" /><Label rcid="0" text="${id}" index="0" /></RenderableNode>`,
    ).join("");
    return `<?xml version="1.0" encoding="UTF-8" ?>
<app-ui>
<status>OK</status>
<topscreen>
<plugin id="dev" name="${title}" />
<screen type="SGScreen" focused="true">
<VideoScene children="0" extends="Scene" focused="true" focusable="true" rcid="0" bounds="{0, 0, 1920, 1080}">
<RenderableNode children="4" focused="true" rcid="0" bounds="{0, 0, 1920, 1080}" index="0">
${
  ready
    ? `<Video rcid="0" bounds="{0, 0, 1920, 1080}" state="${s.player}" />
${label("video-state", s.state)}
${label("video-position", Math.floor(s.position))}
${label("video-source", s.source)}
${label("video-buffering", "-")}
${label("video-error", "")}
<RenderableNode name="_roku-r_9_" focused="true" index="0">${controls}</RenderableNode>`
    : ""
}
</RenderableNode>
</VideoScene>
</screen>
</topscreen>
</app-ui>
`;
  };
  const server = createServer((request, response) => {
    const send = (body, status = 200) => {
      response.writeHead(status, { "Content-Type": "text/xml" });
      response.end(body);
    };
    const path = new URL(request.url, "http://x").pathname;
    tick();
    if (path === "/query/device-info")
      return send(
        "<device-info><serial-number>FAKE-SERIAL-0001</serial-number><model-number>4800X</model-number><model-name>Fake</model-name><software-version>16.0.4</software-version><developer-enabled>true</developer-enabled></device-info>",
      );
    if (path === "/query/active-app")
      return send(
        s.running
          ? `<active-app><app id="dev" type="appl" version="0.1.0">${title}</app></active-app>`
          : "<active-app><app>Roku</app></active-app>",
      );
    if (path === "/query/media-player") {
      const media = s.running
        ? `<player state="${s.player}" error="false"><plugin id="dev" name="${title}" /><format audio="aac" container="${s.source === "hls" ? "hls" : "mp4"}" video="mpeg4_10" /><position>${Math.round(s.position * 1000)} ms</position><duration>60000 ms</duration></player>`
        : '<player state="close" error="false"></player>';
      return send(`<?xml version="1.0" encoding="UTF-8" ?>\n${media}\n`);
    }
    if (path === "/query/app-ui")
      return s.running
        ? send(appUi())
        : send('<app-ui><status>OK</status><topscreen><plugin id="home" /></topscreen></app-ui>');
    if (request.method === "POST" && path.startsWith("/keypress/")) {
      press(path.slice("/keypress/".length));
      return send("");
    }
    if (request.method === "POST" && path === "/launch/dev") {
      s.running = true;
      s.focus = 0;
      s.uiAt = Date.now() + startupMs;
      s.state = "none";
      s.player = "none";
      s.position = 0;
      setTimeout(() => s.running && startPlaying(), startupMs);
      return send("");
    }
    if (request.method === "POST" && path.startsWith("/exit-app/dev")) {
      if (!s.running) return send("", 404);
      setTimeout(() => ((s.running = false), (s.player = "none")), 800);
      return send("");
    }
    return send("", 404);
  });
  return { server, state: s };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? 18060);
  createFakeRoku({ loadMs: Number(process.env.FAKE_LOAD_MS ?? 2000) }).server.listen(
    port,
    "127.0.0.1",
    () => console.log(`fake roku ECP on 127.0.0.1:${port}`),
  );
}
