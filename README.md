# Whisper ASR Rust Client

A React + TypeScript + Vite dashboard to interact with the [Whisper ASR Rust Server](https://github.com/samolubukun/Whisper-ASR-Rust-Server) in real-time.

## Features

- **Real-time Visualization**: Waveform display of incoming audio.
- **Live Transcription**: Shows "partial" results as you speak and "final" results once a segment is completed.
- **WebSocket Integration**: Automatically connects to the local server and handles binary audio streaming.
- **Confidence Scoring**: Highlights transcribed text based on the model's confidence.

## Getting Started

### 1. Install Dependencies
We recommend using `pnpm` for faster installs, but `npm` or `yarn` work as well.
```bash
pnpm install
```

### 2. Configure Server URL
By default, the client connects to `ws://localhost:4002/ws`. If your server is running elsewhere, update the URL in `src/App.tsx`.

### 3. Run in Development Mode
```bash
pnpm dev
```
Open [http://localhost:5173](http://localhost:5173) in your browser.

## Usage

1. Ensure the **Whisper ASR Server** is running.
2. Click the **Record** button to start capturing audio from your microphone.
3. Speak clearly; you will see the transcript appear in real-time.
4. Click **Stop** to end the session.

## Build for Production

To create a production build:
```bash
pnpm build
```
The optimized files will be in the `dist/` directory.
