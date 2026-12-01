# Personal website

My personal site, built around an interactive 3D centrepiece.

- Three.js: the strand sphere (it morphs into a heart) and the travel globe
- GSAP + ScrollTrigger: scroll animations
- Lenis: smooth scrolling

It is plain HTML/CSS/JS with no build step, so it is ready for GitHub Pages.

## Structure

```
Portfolio/
├── index.html      ← all text content lives here
├── css/style.css   ← colours, fonts, layout
├── css/features.css← styles for weather, materials, torch, carousel …
├── js/scene.js     ← 3D sphere / heart: reflection, materials, fireflies, weather look
├── js/globe.js     ← interactive travel globe
├── js/world.js     ← live weather + real sky colours of your home town
├── js/fluid.js     ← ink / smoke cursor (GPU fluid simulation)
├── js/depthphoto.js← 3D depth effect on your About photo
├── js/moments.js   ← Moments: polaroids you can drag, shuffle and open
├── js/theme.js     ← day / night mode with circular reveal
├── js/main.js      ← loader, cursor, text effects, scroll choreography
├── js/animations.js ← extra motion: curtain, line reveals, cursor trail, progress ring,
│                     typewriter facts, timeline, card glare, slot numbers, dealt values,
│                     focusing quote, dodging contact letters, confetti, sun / moon swap
├── css/animations.css ← styles for the above + the drawn வணக்கம் loader
├── tools/update_playlist.py ← refreshes the playlist on the Music card
├── tools/stamp_assets.py   ← version-stamps CSS/JS links (run before publishing)
├── 404.html        ← page shown for broken links
└── assets/         ← put your photos here (me.jpg, photo-1.jpg …)
```

## Features at a glance

- **Day / night:** follows the visitor's local time (night is 7 pm to 6 am). The ☀/☾ button switches it by hand.
- **Live weather:** uses the real weather of your home town, taken from the `data-home` place in the travel list. Rain, storm, snow, mist and sunbeams show in the hero and fade away once you scroll on, so the text stays easy to read. Click the weather pill to preview the other kinds of weather.
- **Music card:** the Music card in "Things I love" shows your JioSaavn playlist (songs link to JioSaavn). JioSaavn can't be read from the browser, so the song list is saved into the page; refresh it with `python tools/update_playlist.py`.
- **Motion details:** the loader draws வணக்கம் and shrinks it into the glowing core; nav links pass through a curtain; text lines rise into view; Story has a glowing timeline; numbers roll like a slot machine; the quote comes into focus; contact letters dodge the cursor; day/night switching sets the sun and raises the moon. All of it is skipped for visitors who prefer reduced motion.
- **Greeting:** the hero chip cycles through Vanakkam (Tamil), Namaskaram (Telugu) and Hello.
- **Real sky:** the top of the page is tinted by your town's actual sunrise and sunset (dawn, day, golden hour, dusk, night).
- **Hero (pinned 3D journey):** while the hero stays pinned, the camera moves in close to the glowing strand tips and pulls back to the whole sphere, while three short text slides change on the left and the warm background fades to grey. An optional 3D head can play before it (see Personalise → 3D head); right now there is none.
- **Sphere:** has wavy, rope-like strands with glowing tips, rising embers, a braided cable plugged into the core (desktop), a mirror reflection, and fireflies (night) or dust (day). It can switch between silk, glass, gold and clay, and it turns into a heart in "Things I love". Click it to make it burst.
- **Ink cursor:** a fluid simulation follows the mouse on desktop.
- **3D photo:** your About photo moves in depth with the mouse.
- **Torch:** in night mode, the torch button turns the page dark and the cursor becomes a light.
- **Signature:** your name is drawn by hand in About and Contact.
- **Moments:** photos as polaroids scattered on a table, with handwritten captions. Drag them around, Shuffle to scatter again, click one to open it (← / → to browse).

## Personalise

1. **Text:** in `index.html`, replace `Your Name`, `Your City`, `Your Hometown`, `Your Degree`,
   `you@example.com` and `yourusername`. Then rewrite the About, Story, Interests and Values text.
2. **Photo:** save your photo as `assets/me.jpg`. In the About section, replace the
   `.photo__placeholder` block with `<img src="assets/me.jpg" alt="Your Name" />`.
   For a stronger 3D effect, add a depth map (white = near, black = far) with
   `data-depth="assets/me-depth.jpg"`. Free AI depth-map tools can make one from any photo.
   Note: photos only become 3D when the site is served over http (GitHub Pages or
   `python -m http.server`). When you open the file directly, the plain photo shows instead.
3. **3D head (hero):** set on `<section class="hero">` with `data-portrait`:
   - `cartoon`: a built-in stylised cartoon head
   - a PNG of your head and neck with a transparent background, plus a depth map (white = near)
     in `data-portrait-depth`. This only turns a little, because one photo has no side view.
   - empty (current): no head; the page opens straight on the sphere
   A real 3D model of your head (.glb) can replace the cartoon later.
4. **Weather town name:** set `data-city="Your City"` on the weather pill (`#weather`) in the hero.
5. **Signature:** change the text inside the two `<svg><text>` elements with class `signature`.
6. **Moments:** add or remove `<figure class="shot">` blocks as you like. Put an image inside each `.shot__img` div, for example
   `<div class="shot__img g1"><img src="assets/photo-1.jpg" alt="Goa trip" /></div>`.
7. **Travel globe:** the Travel section (and its nav link) stays hidden until there are at least two places.
   edit the `<button class="place">` list in the Travel section.
   - `data-lat` / `data-lon`: coordinates (right-click a place in Google Maps to copy them)
   - `data-year`, `data-note`: shown on the info card
   - `data-home`: marks your home town. Arcs fly from there to every other place.
   - Update the Places / Countries counts (`data-count`) to match.
8. **Share preview:** the `og:` tags in the `<head>` point to https://praveentn-06.github.io/Praveen-Portfolio/ and use `assets/og-image.jpg` (1200 × 630) as the preview picture. Replace that image to change the card.
9. **Colours:** edit the variables at the top of `css/style.css`. `--accent` is the glowing orange.

## Run locally

```bash
python -m http.server 8000   # then open http://localhost:8000
```

## Deploy to GitHub Pages

```bash
git init
git add .
git commit -m "My personal website"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-username>.github.io.git
git push -u origin main
```

Then go to **Settings → Pages → Deploy from a branch → main / (root)**.

## Notes

- Libraries load from CDNs at pinned versions: three.js r128, GSAP 3.12.5, Lenis 1.1.13,
  topojson-client 3.1.0, and world-atlas 2.0.2 for the land shapes.
- If WebGL is unavailable, the page shows a CSS fallback. If the visitor has
  "reduce motion" turned on, the motion is toned down.
