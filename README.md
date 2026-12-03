# Room Acoustics Analyzer

A browser tool for working out low-frequency problems in a rectangular listening room: room modes, how your seat and speakers couple to them, speaker-boundary interference, and where to put one to four subwoofers.

**Live:** https://room-acoustics-app.vercel.app

## What it does

Enter room dimensions, any wall openings, your listening position, and your speakers and subs. It shows:

1. **Room information**: volume, Schroeder frequency, axial fundamentals, room ratio, and every mode up to the Schroeder frequency.
2. **Listening position analysis**: relative pressure of each mode (up to 120 Hz) at your seat, with likely peaks and nulls highlighted.
3. **Speaker position analysis**: boundary gain, first speaker-boundary interference (SBIR) cancellation for all six surfaces, and which modes each speaker drives strongly or weakly.
4. **Combined analysis**: mode-by-mode table of seat pressure against each speaker's excitation.
5. **LLM prompt**: copies the full analysis as a structured prompt you can paste into a chat model for placement and treatment suggestions.
6. **Subwoofer placement optimizer**: scores every combination of 16 candidate floor positions for 1–4 subs by predicted flatness at your seat.

State lives in the URL, so a permalink restores the whole setup. You can also export and import it as JSON.

## The model and its limits

Everything lives in [`src/acoustics.js`](src/acoustics.js) as pure functions, with tests in [`src/acoustics.test.js`](src/acoustics.test.js).

- **Modes** use the standard rectangular-room formula `f = c/2 · √((n/L)² + (m/W)² + (l/H)²)` with c = 1130 ft/s.
- **Mode pressure** at a point is the cosine mode shape. Wall openings weaken modes along that dimension. This is a heuristic, not a simulation.
- **SBIR** reports the first quarter-wavelength cancellation, `f = c / 4d`, for each boundary.
- **Subwoofer optimizer** uses a modal sum (room Green's function) as in Welti & Devantier, *Low-Frequency Optimization Using Multiple Subwoofers*, JAES 2006. Subs are summed coherently at equal level and delay. Every mode gets the same damping (from an assumed RT60 of 0.4 s), and the (0,0,0) pressure mode is included. The score is `100 − 10 × σ`, where σ is the standard deviation of the 20–120 Hz response in dB.
- **Dipole** handling and **boundary gain** are rough rules of thumb.

It assumes a rigid, empty, rectangular room. It ignores wall openings in the optimizer, sub delay and gain tuning, and seat-to-seat variation. Use it to compare options and build intuition, then measure (for example with [REW](https://www.roomeqwizard.com/)) before committing to a layout.

## Development

```bash
npm install
npm run dev     # local dev server
npm test        # unit tests for the acoustics model
npm run build   # production build to dist/
```

Built with React, Vite, and Tailwind. Pushes to `main` deploy to Vercel automatically.

## License

[MIT](LICENSE)
