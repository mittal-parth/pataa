# Pataa design system

Pataa helps an Owner show a delivery driver the last stretch to a saved Place. The interface follows that walk from a recognizable landmark to the door.

## Layout

Use a compact shared header and a centered workspace on desktop. On phones, put the map above the Place summary. Open editing and call forms in bottom sheets with an accessible close button. Give each nested screen a back link to its parent. Keep map attribution visible.

## Color and type

Use the light and dark semantic colors in tokens.css. Forest green identifies the primary action and the path on a map. Use sage, lavender, and apricot for progress cards. Each card pairs its color with a recognizable symbol, a real count and a label. Use locally served Geist Sans throughout. Set the largest page titles in a tight, medium weight and keep form labels and body text comfortably spaced.

## Interaction

Use a single filled primary action in each task area. Secondary actions use a quiet outline or a text link. Show focus immediately, keep controls at least 44 pixels high, and respect reduced motion. Show saving, success and error feedback next to the action. Sheets trap focus, close with Escape, and return focus to the trigger.

## Public landing page

The public page is always light. Open with the benefit to the person receiving a delivery. Keep the headline and one short explanation in the open sky of the illustrated street. Use deep green trees, pastel buildings and the paper grain of the sign-in illustration. Preserve the original ink colours of each illustration at full opacity. On all screens, show just the brand above the headline and use Get started for sign-in. Keep the sign-in page and dashboard on their own theme preference.

Let visitors scroll through all three steps. The phone preview follows the step they’re reading, above the text on mobile and alongside it on desktop. Keep the desktop controls as shortcuts.

Pair the scripted Hinglish sample with the driver’s view of each stop. Play on request. Match the speaker portrait to the voice and show one caption at a time. Visitors can switch between English and Hindi captions, open the full transcript or jump to a stop without starting playback.

## Exports

The landing page scopes its daylight colors in [tokens.css](tokens.css). The [shared app aliases](app/globals.css) still follow the system or account preference. The examples below map the illustrated paper and primary action into each format.

### CSS

```css
.landing {
  --paper: oklch(97.6% .027 92);
  --forest: oklch(34% .063 158);
}
```

### Tailwind v4

```css
@theme inline {
  --color-illustration: var(--paper);
  --color-primary: var(--forest);
}
```

### DTCG light palette

```json
{
  "walk-paper": { "$type": "color", "$value": { "colorSpace": "oklch", "components": [0.976, 0.027, 92] } },
  "forest": { "$type": "color", "$value": { "colorSpace": "oklch", "components": [0.34, 0.063, 158] } }
}
```

### shadcn/ui

```css
.landing {
  --background: var(--paper);
  --foreground: var(--ink);
  --primary: var(--forest);
  --primary-foreground: var(--surface);
}
```
