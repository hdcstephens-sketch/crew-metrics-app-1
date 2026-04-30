# Rowing Metrics

Expo / React Native build for monitoring multiple Concept2 PM5 dashboards on iPhone, Android, and Mac.

## What this build does

- Runs on Mac through Expo web with live Web Bluetooth PM5 connections
- Runs on iPhone and Android through native BLE with `react-native-ble-plx`
- Shows a pairing menu for connecting multiple PM5 monitors into one dashboard
- Streams live pace, power, rate, heart rate, drag factor, split, and stroke metrics

## PM5 data

The app uses the documented Concept2 rowing characteristics:

- `0x0031` general status
- `0x0032` additional status 1
- `0x0033` additional status 2
- `0x0035` stroke data
- `0x003E` additional status 3

It also writes `0x0034 = 2` to request the documented `250 ms` general-status sample rate.

## Stack

- Expo SDK 55
- React Native 0.83
- `react-dom`
- `react-native-web`
- `react-native-ble-plx`
- `@react-native-async-storage/async-storage`

## Local development

### Mac preview

1. Install dependencies:

```bash
npm install
```

2. Start the Mac/browser build:

```bash
npm run mac
```

### Native preview

The native app uses live BLE data from nearby PM5 monitors.

1. Install dependencies:

```bash
npm install
```

2. Generate native projects after config/plugin changes:

```bash
npx expo prebuild
```

3. Build and install the native app:

```bash
npm run ios
```

```bash
npm run android
```

4. Start the Metro bundler for the dev client:

```bash
npm run start
```

5. Typecheck:

```bash
npm run typecheck
```

## Notes

- On Mac, Web Bluetooth requires a Chromium-based browser window. The included launcher opens Chrome in app mode.
- On Mac, the Bluetooth chooser selects one PM5 at a time, so repeat pairing to add multiple ergs.
- The UI does not impose a monitor cap; the practical limit depends on the Mac/iPhone/iPad Bluetooth stack.
- iOS is configured to build React Native from source because React Native 0.83 prebuilt iOS artifacts can fail when the project path contains spaces.

## Source docs

- Concept2 software development page: https://www.concept2.com/support/software-development
- Concept2 PM CSAFE / BLE definition PDF: https://cms.concept2.com/sites/default/files/2026-03/Concept2%20PM%20CSAFE%20Communication%20Definition.pdf
- `react-native-ble-plx` Expo setup: https://github.com/dotintent/react-native-ble-plx
