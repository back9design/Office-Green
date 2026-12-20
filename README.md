# Office Green: Putting Sim

A standalone, mobile-first putting simulator that runs in the browser. Practice on a virtual green in **Sim Mode**, or putt a real ball on carpet and let the phone camera measure launch speed and angle.

**Live app:** [https://back9design.github.io/Office-Green/](https://back9design.github.io/Office-Green/)

## Phone camera setup (Android Chrome)

1. Open the live URL in **Chrome on Android**. Camera access requires HTTPS, which GitHub Pages provides.
2. Tap **Start Camera**. Allow camera permission when Chrome asks. The rear camera is requested first.
3. If permission was blocked, tap the lock icon in the address bar → **Permissions** → **Camera** → **Allow**, then tap **Start Camera** again.
4. Rest the phone on a stand or stack of books so the rear camera looks down the putting line. Keep the carpet evenly lit.
5. Run the calibration wizard with a Letter sheet, credit card, dollar bill, golf ball, quarter, or office pen. Align the overlay to the object, then remove it.
6. Place a **white golf ball** in the **Start Box** and putt through the virtual **Launch Gate**. No physical gate is required.

Use **Reset** to set up the next putt. **Auto reset 3s** returns the camera to ready after each result. Status text reads **Camera reset** when the tracker is ready again.

## Local development

```bash
npm ci
npm run dev
```

```bash
npm run build
npm run preview
```

Pushes to `main` build and deploy `dist` to GitHub Pages.
