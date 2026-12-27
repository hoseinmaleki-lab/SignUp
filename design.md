# Design: SignUp

The visual direction for every screen. Change it here first, on purpose.

## Direction

Set with Hallmark from its **Grid** theme (Swiss style, editorial), adapted to Rutgers colours. The booking page counts as an app screen: one task, no marketing sections.

- **The idea:** the date is the picture. The chosen or booked day is set at poster scale on a scarlet field. Everything beside it stays plain.
- **Layout:** desktop splits 5 to 7, a scarlet field on the left and a white sheet with the task on the right. On a phone the field becomes a header. Text is flush left, never centred.
- **Surfaces:** flat colour and white space. Square corners, no shadows, no cards, no gradients. Hairlines only between rows of dates.
- **Not used:** a logo (none is approved), web fonts, illustrations, photographs, and Hairline figures. Hairline's line drawings would add strokes to a design built without them.

## Dashboard

- **The idea carries over:** in the schedule each day number is set large, and confirmed ones are scarlet. Nothing else on the page competes with them.
- **Layout:** a scarlet bar with the series name and five sections, then one white column. No sidebar. Lists with hairlines, no cards and no tiles of figures.
- **Forms open in place,** on `mist`, next to what they change. The only dialogs are the link with its email draft, and a question before something that cannot be undone.
- **Row actions:** the likely next step is a gray button, the rest are in the row's menu. The scarlet button belongs to the open form.

## Tokens

`src/styles/tokens.css` is the only place values are defined. `src/theme.ts` maps Astryx's tokens onto them.

| Token | Value | Job |
|---|---|---|
| `scarlet` | `#CC0033` | The field, the main action, the selected date |
| `gray` | `#5F5F5F` | Secondary text and taken dates |
| `paper` | `#FFFFFF` | The sheet, and text on scarlet |
| `ink` | `#1F1A1B` | Text on white |
| `mist`, `line` | `#F6F3F3`, `#DDD8D9` | Selected row and notices; hairlines |

Type is the system font stack in two weights, 700 for headings and 400 or 500 for the rest. Light mode only.

## Controls

- Astryx components, imported one by one. Restyle them in `src/theme.ts`, not on a page.
- One scarlet button per screen, 52px high. Other actions are underlined text or a pale gray button.
- Touch targets are at least 44px. Focus is a 2px outline that appears at once, on fields and menus too.
- A date's status is always a word, never only a colour.
- Motion only shows a change of state, and stops under reduced motion.

## Words

Plain sentences in sentence case. No labels in capitals, dashes as punctuation, exclamation marks or dots between items. A button says what it will do, including the date: "Reserve Friday, March 5". An error says what happened and what to do next.

- After reserving: "Reservation received" and "Pending organizer confirmation".
- After the organizer confirms: "Visit confirmed".
- With no seminar title, the heading is "Choose your date". Empty fields leave nothing behind.
