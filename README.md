# EOCobra

A from-scratch Endless Online server emulator written in TypeScript. Built on raw TCP sockets with the [eolib](https://github.com/Cirras/eolib-ts) protocol library and SQLite for persistence.

Still very much a work in progress — most of the core gameplay loop is functional but there's a lot left to flesh out.

## What works so far

- Account creation, login, character creation/deletion
- Full movement, warping, and map management (~290 maps loaded from EMF)
- NPC spawning, pathfinding, and combat AI
- Player combat (melee + spells), party system, trading
- Item pickup/drop, equipment, inventory, bank, locker, chests
- Shops, barbers, guilds, boards, jukeboxes
- Chat (local, global, admin, party, guild)
- Sit/chair mechanics, doors, emotes
- Admin commands and moderation tools
- Marriage / priest ceremonies (partially)
- Quest system (stubbed, needs actual quest scripting)
- Configurable rates, formulas, limits via JSON

## Stack

- **Runtime**: Node.js (ES modules)
- **Language**: TypeScript (strict mode)
- **Networking**: Raw TCP via `net` module + eolib packet encoding
- **Database**: SQLite through `better-sqlite3`
- **Dashboard**: Electron app for server management (lives in `dashboard/`)

## Project structure

```
src/
  server.ts          — entry point, boots the server and reads stdin
  net/               — EOServer, EOClient, packet handler registry
  handlers/          — one file per packet family (Walk, Talk, Item, etc.)
  game/              — game data loading, map manager, NPC AI, formulas
  db/                — database wrapper and schema
  utils/             — logger
config/              — server configuration JSONs
data/
  pub/               — EO pub files (items, npcs, spells, classes)
  maps/              — EMF map files
  db/                — SQLite database location
dashboard/           — Electron dashboard app
```

## Getting started

```bash
# install deps
npm install

# build
npm run build

# run
npm start
```

You'll need the EO pub files and maps in `data/`. The server listens on port `8082` by default (configurable in `config/config.json`).

For the dashboard:
```bash
cd dashboard
npm install
npm run dev
```

## Config

Everything is driven by the JSON files in `config/`. The main one is `config.json` — server host/port, version info, rate limits, character defaults, database path, etc. Other files handle things like admin levels, formulas, drop tables, NPC behavior, and so on.

## License

MIT
