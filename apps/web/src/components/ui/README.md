# Form controls

One control library for the customer site and the admin dashboard. Import from
`@/components/ui/controls`. The living reference, with every control in every state and size, is
at `/admin/ui-kit` (staff only).

## Rules

1. **Never use a native control outside this folder.** No `<input>`, `<select>`, `<textarea>` or
   `<option>`, and no hand-rolled `role="checkbox" | "radio" | "switch" | "combobox" | "listbox"`
   elements. ESLint (`no-restricted-syntax` in `eslint.config.mjs`) fails the build if you do.
2. **Do not restyle a control from a page.** Height, radius, border, fill, focus ring and the
   disabled / read-only / invalid looks come from the `.ctl*` classes in `app/globals.css`, which
   use the `@theme` tokens. Pages pass `wrapClassName` for width and grid placement only.
3. **One density switch.** `size="md"` (default, 44px: customer pages and forms) or `size="sm"`
   (36px, and 44px on phone-width screens: admin filters and tables). `<ControlDefaults size="sm">`
   sets it for everything inside (the admin `Toolbar` does this).
4. **Label, hint, error.** Every control takes `label` (required; `hideLabel` keeps it for screen
   readers only), `hint` and `error`. The error replaces the hint, is linked with
   `aria-describedby`, sets `aria-invalid` and is announced.
5. **Test ids** go on the element a test interacts with: the `<input>` of text-like fields, tick
   boxes, radios and file uploads; the trigger of a select or picker. Selects and pickers expose
   the value as `data-value` on the trigger and their options as `role="option"` with `data-value`.
6. A missing control is added here, shown on `/admin/ui-kit`, and listed below.

## Shared props

| Prop | Meaning |
| --- | --- |
| `label`, `hideLabel` | Visible label, or screen-reader only |
| `hint`, `error` | Text under the control; the error wins |
| `size` | `'md'` or `'sm'` |
| `wrapClassName` | Class of the outer wrapper (width, grid span) |
| `disabled`, `readOnly`, `required` | States; `required` adds the asterisk |
| `data-testid` (or `testId` on pickers) | See rule 5 |

## Components

Text-like fields forward every native `<input>` attribute (`name`, `autoComplete`, `maxLength`,
`onChange(event)`, ...), so forms submit on Enter and password managers work.

| Component | Value | Notes |
| --- | --- | --- |
| `TextField` | `value` / `onChange(event)` | `icon`, `prefix`, `suffix`, `clearable`, `loading`, `trailing` |
| `PasswordField` | as `TextField` | Real `type="password"` with a show/hide button |
| `NumberField` | text, `onChange(event)` | Numeric keyboard; `decimal`; the form validates the text |
| `MoneyField` | rupee text (`"1500.50"`), `onChange(event)` | `onPaisaChange(paisa \| null)` and `data-paisa` give whole paisa (digit arithmetic, no floats); thousands separators are drawn while not focused, the input value stays as typed |
| `PhoneField` | E.164 string, `onChange(value)` | Country calling code select plus number; a pasted or autofilled `+…` number is split |
| `TextArea` | `value` / `onChange(event)` | Native `<textarea>` attributes |
| `SearchField` | `value` / `onChange(event)` | Search icon, clear button; `onSearch(term)` adds a button and runs on Enter |
| `Select` | `value: string`, `onChange(value)` | `options: { value, label, description?, disabled? }[]`, `placeholder`, `searchable` (default: more than ten options), `loading`, `icon`, `name`, `emptyText`. Custom listbox: arrows, Home/End, type-ahead, Enter, Escape; bottom sheet on phones |
| `MultiSelect` | `value: string[]`, `onChange(values)` | Same props as `Select` |
| `LocationAutocomplete` | `{ id, name } \| null` | Place search against the API |
| `RoutePicker` | two `{ id, name } \| null` | Origin and destination as one box with a swap button |
| `DatePicker` | `'YYYY-MM-DD'` or `''`, `onChange(value)` | Type it or pick it; `min` / `max` limit the calendar |
| `DateRangePicker` | `{ from, to }`, `onChange(range)` | `fromTestId`, `toTestId`, `errorTestId`, `fromLabel`, `toLabel` |
| `DateTimePicker` | UTC ISO string or `null`, `onChange(iso)` | Kathmandu time, half-hour slots; `min` / `max` (Date), `openSignal`, `disabledText`; `editable` also accepts a typed `YYYY-MM-DD HH:MM` to the minute |
| `TimePicker` | `'HH:MM'` (or any option value), `onChange(value)` | Half-hour slots by default; `options` for specific instants |
| `Checkbox` | `checked` / `onChange(event)` | Real checkbox input; `description`, `error` |
| `CheckboxGroup` | `value: string[]`, `onChange(values)` | `options: { value, label, description?, disabled?, testId? }[]`, `inline`, `legendClassName` |
| `Radio`, `RadioGroup` | `value`, `onChange(value)` | Same option shape as `CheckboxGroup` |
| `RadioCard` | `checked`, `onChange(value)` | A radio as a selectable card (`title`, `description`, `icon`) |
| `SegmentedControl` | `value`, `onChange(value)` | `variant="segmented"` (one track) or `"pills"`; `scroll` keeps pills on one line. A radio group: arrow keys move and choose |
| `Switch` | `checked`, `onChange(boolean)` | `description`, `loading` |
| `FileUpload` | `file: File \| null`, `onChange(file)` | `variant="zone"` (drop area plus button, shows name and size) or `"button"`; `accept`, `formats`, `loading`; a real `<input type="file">` (`testId`) covers the control. The parent validates type and size and passes `error` |

All times shown and picked are Asia/Kathmandu; values stay UTC ISO strings (`DateTimePicker`) or
Kathmandu calendar days (`DatePicker`, `DateRangePicker`).

## Behaviour shared by pickers

- Popovers are positioned against the viewport, so they are not clipped inside dialogs or
  tables, and become a bottom sheet below 640px.
- Escape closes the popover (not the dialog around it) and returns focus to the control; a press
  outside or tabbing away closes it without moving focus.
- Motion respects `prefers-reduced-motion` (global rule in `globals.css`).

## Files

`field.tsx` (label/hint/error shell, size context) · `text-field.tsx` · `select.tsx` ·
`choice.tsx` (tick boxes, radios, segmented control, switch) · `date-pickers.tsx` ·
`file-upload.tsx` · `location-autocomplete.tsx` · `route-picker.tsx` · `popover.tsx` · `controls.ts` (the barrel).
