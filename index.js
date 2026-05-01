const express = require("express");
const app = express();
const port = process.env.PORT || 3000;

app.get("/", (req, res) => {
  const title = process.env.SITE_TITLE || "Hello from Olaia";
  const subtitle = process.env.SITE_SUBTITLE || "Deployed to sovereign European infrastructure.";
  const bg = process.env.SITE_BG || "#0a0a12";
  const accent = process.env.SITE_ACCENT || "#c8921e";

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    * { margin: 0; padding: 0; box-sizing: border-box; }
    body {
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: ${bg};
      color: #fff;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
    }
    .container { text-align: center; padding: 40px; }
    h1 { font-size: 3rem; margin-bottom: 16px; letter-spacing: -1px; }
    .accent { color: ${accent}; }
    p { font-size: 1.2rem; opacity: 0.7; max-width: 500px; margin: 0 auto; }
    .meta {
      margin-top: 40px;
      font-size: 0.8rem;
      opacity: 0.3;
      font-family: monospace;
    }
  </style>
</head>
<body>
  <div class="container">
    <h1>${title}<span class="accent">.</span></h1>
    <p>${subtitle}</p>
    <div class="meta">olaia.eu · hetzner falkenstein · ${new Date().toISOString()}</div>
  </div>
</body>
</html>`);
});

app.get("/health", (req, res) => res.json({ status: "ok" }));

app.listen(port, () => console.log(`listening on ${port}`));
