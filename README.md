# ScribbleHero

[Play the browser demo](https://kaijucake.github.io/ScribbleHero/)

ScribbleHero is an independent twin-stick arena game. This browser demo includes three authored waves, an endless arena, four weapons, a workshop, and browser-local saves. It runs with Canvas graphics and synthesized sound and requires no install or account. Story and native desktop builds are future milestones.

## Controls

| Action           | Keyboard and mouse                 | Touch                   |
| ---------------- | ---------------------------------- | ----------------------- |
| Move             | WASD or arrows                     | Left stick              |
| Aim and fire     | Mouse and left click or Space      | Right stick             |
| Switch weapon    | 1–4 or Q/E                         | Weapon button           |
| Pause or restart | P or Escape to pause, R to restart | Pause or Restart button |

## Run locally

Open `browser/index.html` or serve `browser/` with any static HTTP server. For example, with Python 3 installed, run `python -m http.server 8000 --directory browser --bind 127.0.0.1` and open `http://127.0.0.1:8000/`.

The demo derives from the v0.0.21 PaperWars browser prototype. This repository contains its independent arena code, procedural graphics, and authored wave schedule. The MIT license and original code notice are in [LICENSE](LICENSE).

## Deployment

GitHub Actions checks JavaScript syntax and publishes the static files under `browser/` to GitHub Pages on updates to `main`. The [Pages workflow](.github/workflows/pages.yml) can also be run manually.
