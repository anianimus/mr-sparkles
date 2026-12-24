<p align="center">
  <img src="ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png" width="128" height="128" alt="Mr. Sparkles app icon: a walker on a night street, a lit trail behind and a beam lighting the street ahead.">
</p>

<h1 align="center">Mr. Sparkles</h1>

<p align="center">
  A free iOS walking app where a little character with a flashlight lights up your city, one street at a time, as you walk it.<br>
  It is preparing for launch and is not available yet; in a browser it runs a demo walk through New York.<br>
  No account needed: your data is on your phone.
</p>

<p align="center">
  <a href="https://anianimus.github.io/mr-sparkles/?sim=fast"><img src="https://img.shields.io/badge/Try_the_demo_walk-000?style=for-the-badge" alt="Try the demo walk" height="40"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/iPhone-records_with_the_screen_locked-1c1c1e?logo=apple" alt="The iPhone app records with the screen locked">
  <img src="https://img.shields.io/badge/web-demo_walk_through_New_York-1c1c1e" alt="The web version is a demo walk through New York">
  <img src="https://img.shields.io/badge/data-on_your_phone-1c1c1e" alt="Your data is on your phone">
</p>

<p align="center">
  <img src="docs/images/start.jpg" width="250" alt="Before a walk: the walker on the map of the West Village among lit streets, his beam half open, over the flashlight switch that starts the walk.">
  <img src="docs/images/walk.jpg" width="250" alt="Mid-walk: the walker on Hudson Street. Jane, Greenwich and Bank Streets around one block are lit, and the streets below and to the right are still dark.">
  <img src="docs/images/stats.jpg" width="250" alt="A tap on the map shows the walk so far: 22:16, 2.09 km and 2,793 steps, with an End button. Bank Street is lit; West 11th Street ahead is still dark.">
</p>

---

## What is Mr. Sparkles?

Most people know their city by the same few streets.
Mr. Sparkles gives you a small, playful reason to take a different one: he is curious about the city, and he can only go where you go.

The map starts in fog, and he stands where you are.
You walk, and he walks with you.
The street you walk lights up with its name and its houses, and stays lit.
Over time the map shows the city you have explored, and the dark areas show where you have not been yet.

The app opens on your map, with every street you have lit and the walker where you are.
Under him is a flashlight switch, "Slide to light up": his beam opens as you slide it, and at the end the walk starts.
During the walk you see the map, him and the beam of his flashlight.

## Who walks

Mr. Sparkles is your partner on the walk.
He is a ghost light, and in the settings you can pick a moth or a little star instead.
The walker shows what happens on the walk: it leans when you walk, glows when a new street lights, looks around when you stop, dozes when you stand still for a long time, and wobbles when you tap it.
When you stand still, ride too fast or lose GPS, the map zooms in on the walker and a speech bubble says what happens.
When you ride, the walker sits in a small tram.
With reduced motion on, only its face changes.

---

# Features

## Streets light when you walk them

Walk half of a block and the whole block lights up.
If you walk less, only the parts you walked light up.
A lit street gets lit windows in its houses, and its name shows in one of four moon tints.

## The flashlight

A beam of light points the way you go, or the way the phone points in the iPhone app.
Walls stop it.
Houses that the beam reaches stay faintly visible on the map, but they do not light a street.
In the settings you set how far the beam reaches (70 to 150 m) and how wide it is.

## Only real walking counts

You cannot tap a street to light it.
The app ignores inaccurate fixes, sudden jumps, and anything faster than a fast walk, such as a bike, a tram or a car.
It follows your walk from street to street, so the walk lights as one line and a side street you pass stays dark.

## Records with the screen locked

The iPhone app keeps recording when the screen is locked.
When you unlock it, the streets you walked light up.

## Walk stats

Tap the map to see the time, the distance and an estimate of your steps, and to end the walk.
After the walk, the map shows all of it, brighter than the streets you lit before, with your new streets, distance and time below.
Some walks get a badge, such as your 100th street, your longest walk or a walk at full moon.
Share makes a picture of your lit streets and numbers on the phone, without the map or street names.

<p align="center">
  <img src="docs/images/summary.jpg" width="250" alt="After a walk: the whole walk glows on the map of the West Village, brighter than the streets lit before. Below, a badge says your 10th street, with 6 new streets, 2.41 km, 27 min and 15 streets lit so far, over Done and Share.">
</p>

---

# Install

**On iPhone**, the app records real walks, with the screen locked too.
[Run it from Xcode](docs/guide.md#run-it-from-xcode) with a free Apple Account.

**In any browser**, **https://anianimus.github.io/mr-sparkles/?sim=fast** is a demo: the walker walks a loop through the West Village in New York at 10× speed, then goes on to streets that are still dark.
The demo does not read your location or your compass.

# Use

1. Allow location, and slide the flashlight switch.
2. Walk: each street lights as you walk along it.
3. Turn the phone to point the flashlight.
4. Tap the map for your time, distance and steps, and to end the walk.

---

# Privacy

Your walks, your lit streets and what your flashlight has seen stay on your phone, in the app's own storage.
There is no account, no server and no analytics.
Apart from the app itself, the only downloads are the map tiles from [OpenFreeMap](https://openfreemap.org), which sees the rough area you walk in but not your track.
The iPhone app asks for location only *While Using the App*.

# How it works

- **Real walking only.** GPS fixes pass a filter, and the whole walk is matched to connected streets, so it lights one unbroken line.
- **One download per tile.** The vector tiles that draw the map are also parsed into the street graph and the houses.
- **Fog on the GPU.** One MapLibre layer draws the fog, the lit streets, and the shadows every wall casts in your light.

The stack: TypeScript and Vite, MapLibre GL with custom WebGL layers, OpenFreeMap vector tiles, and a Capacitor shell with Swift GPS for iPhone.
How each part works, and why, is in the [decisions](docs/adr/), one file per area.

# Build from source

You need Node 22 or later.

```sh
git clone https://github.com/anianimus/mr-sparkles && cd mr-sparkles
npm ci
npm run dev        # http://localhost:5173
```

In a browser it is the demo walk; **http://localhost:5173/?sim=fast** walks it at 10× speed.
`npm test` runs the unit tests, and `npm run build` type-checks and builds into `dist/`.
The [guide](docs/guide.md) covers the iPhone app and TestFlight.

# Contributing

Read [AGENTS.md](AGENTS.md) for the invariants and the code style, and the [product brief](docs/brief.md) before you write words that people read.
Read the [decisions](docs/adr/) for the area you change, and edit them in the same pull request when your change makes or reverses one.
This repository is public: keep secrets, account details and personal data out of every commit, as AGENTS.md lists.

---

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors · Tiles: [OpenFreeMap](https://openfreemap.org) / [OpenMapTiles](https://www.openmaptiles.org/).
