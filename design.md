# Pataa design system

Pataa helps an Owner show a delivery driver the last stretch to a saved Place. The interface follows that walk from a recognizable landmark to the door.

## Layout

Use a compact shared header and a centered workspace on desktop. On phones, put the map above the Place summary. Open editing and call forms in bottom sheets with an accessible close button. Give each nested screen a back link to its parent. Keep map attribution visible.

## Color and type

Use the light and dark semantic colors in tokens.css. Forest green identifies the primary action and the path on a map. Use sage, lavender, and apricot for progress cards. Each card pairs its color with a recognizable symbol, a real count and a label. Use locally served Geist Sans throughout. Set the largest page titles in a tight, medium weight and keep form labels and body text comfortably spaced.

## Interaction

Use a single filled primary action in each task area. Secondary actions use a quiet outline or a text link. Show focus immediately, keep controls at least 44 pixels high, and respect reduced motion. Show saving, success and error feedback next to the action. Sheets trap focus, close with Escape, and return focus to the trigger.
