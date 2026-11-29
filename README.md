# Proland

A Dynamic Island for Windows: a black pill at the top of your screen that shows timers, alarms, what's playing (with word-synced lyrics), your AI coding agents, volume and brightness, and a drawer of small applets. Built with Electron, React and [islandcn](https://islandcn.dev).

## Run

```powershell
npm install
npm run dev
```

## Build the installer

```powershell
npm run dist
```

The installer is written to `release/`.

## Release an update

The installed app checks this repository's GitHub releases at launch and every six hours, downloads new versions in the background, and installs them on restart. To publish one:

```powershell
npm version patch
git push --follow-tags
```

Pushing the tag runs the Release workflow, which builds the installer and attaches it to a new GitHub release.

## Use

- Click the island (or rest on it, with hover opening on) to open its pages: **Music**, **Agents** and **Applets**. Swipe with two fingers or press ← → to change page.
- Settings open from the tray icon or **Ctrl+Alt+I**.
