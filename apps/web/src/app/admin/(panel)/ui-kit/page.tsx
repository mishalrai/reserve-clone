'use client';

import { useState, type ReactNode } from 'react';
import { PageHeader, Panel } from '@/components/admin/kit';
import { Button } from '@/components/ui/button';
import {
  Checkbox,
  CheckboxGroup,
  DatePicker,
  DateRangePicker,
  DateTimePicker,
  FileUpload,
  LocationAutocomplete,
  MoneyField,
  MultiSelect,
  NumberField,
  PasswordField,
  PhoneField,
  Radio,
  RadioCard,
  RadioGroup,
  SearchField,
  SegmentedControl,
  Select,
  Switch,
  TextArea,
  TextField,
  TimePicker,
  type ControlSize,
  type DateRange,
  type PickedLocation,
} from '@/components/ui/controls';

/**
 * The living reference for the form-control library: every control, in both sizes and in each
 * state, on one page. Open it after changing anything in src/components/ui to see that heights,
 * radii, borders, focus rings and label / hint / error placement still line up.
 */

const CITIES = ['Kathmandu', 'Pokhara', 'Chitwan', 'Lumbini', 'Butwal', 'Biratnagar', 'Dharan', 'Janakpur', 'Nepalgunj', 'Bhaktapur', 'Lalitpur', 'Hetauda'].map((c) => ({ value: c.toLowerCase(), label: c }));
const ENGINES = [
  { value: 'PETROL', label: 'Petrol' },
  { value: 'DIESEL', label: 'Diesel' },
  { value: 'ELECTRIC', label: 'Electric', description: 'Charging stops are planned for you' },
  { value: 'HYBRID', label: 'Hybrid', disabled: true },
];
const SIZES: { size: ControlSize; title: string }[] = [
  { size: 'md', title: 'Comfortable (md): customer pages and forms' },
  { size: 'sm', title: 'Compact (sm): admin filters and tables' },
];
const ERROR = 'This field has a problem';

function Row({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-t border-line/50 pt-4 first:border-0 first:pt-0" data-testid="ui-kit-row">
      <h3 className="mb-3 text-xs font-bold uppercase tracking-wider text-secondary">{title}</h3>
      <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 xl:grid-cols-4">{children}</div>
    </div>
  );
}

function Section({ id, title, note, children }: { id: string; title: string; note?: string; children: (size: ControlSize) => ReactNode }) {
  return (
    <Panel title={title} className="mb-5" testId={`ui-kit-${id}`}>
      {note && <p className="-mt-2 mb-4 text-sm text-secondary">{note}</p>}
      <div className="flex flex-col gap-5">
        {SIZES.map((s) => (
          <div key={s.size} data-size-block={s.size}>
            <p className="mb-3 text-sm font-semibold">{s.title}</p>
            <div className="flex flex-col gap-4">{children(s.size)}</div>
          </div>
        ))}
      </div>
    </Panel>
  );
}

export default function UiKitPage() {
  const [text, setText] = useState('Asha Tester');
  const [empty, setEmpty] = useState('');
  const [password, setPassword] = useState('correct horse battery');
  const [count, setCount] = useState('4');
  const [percent, setPercent] = useState('10');
  const [amount, setAmount] = useState('12500.50');
  const [paisa, setPaisa] = useState<number | null>(1250050);
  const [phone, setPhone] = useState('+9779800000000');
  const [notes, setNotes] = useState('');
  const [search, setSearch] = useState('');
  const [searched, setSearched] = useState('');
  const [city, setCity] = useState('');
  const [engine, setEngine] = useState('DIESEL');
  const [engines, setEngines] = useState<string[]>(['PETROL', 'ELECTRIC']);
  const [day, setDay] = useState('');
  const [range, setRange] = useState<DateRange>({ from: '', to: '' });
  const [when, setWhen] = useState<string | null>(null);
  const [typedWhen, setTypedWhen] = useState<string | null>(null);
  const [time, setTime] = useState('09:00');
  const [agree, setAgree] = useState(true);
  const [sort, setSort] = useState('price_asc');
  const [method, setMethod] = useState('CASH');
  const [channel, setChannel] = useState('email');
  const [report, setReport] = useState('bookings');
  const [on, setOn] = useState(true);
  const [file, setFile] = useState<File | null>(null);
  const [place, setPlace] = useState<PickedLocation | null>(null);

  return (
    <div data-testid="ui-kit">
      <PageHeader title="UI kit" description="Every form control in every state and size. All pages, customer and admin, use exactly these components from src/components/ui." />

      <Section id="text" title="Text field" note="Label above, hint or error below. Errors are linked to the field and announced.">
        {(size) => (
          <>
            <Row title="States">
              <TextField size={size} label="Default" value={text} onChange={(e) => setText(e.target.value)} hint="A hint sits under the field" data-testid={`kit-text-${size}`} />
              <TextField size={size} label="Placeholder" placeholder="Hotel, street or landmark" value={empty} onChange={(e) => setEmpty(e.target.value)} />
              <TextField size={size} label="Required, with an error" required value={empty} onChange={(e) => setEmpty(e.target.value)} error={ERROR} data-testid={`kit-text-error-${size}`} />
              <TextField size={size} label="Disabled" value="Cannot be changed" disabled readOnly />
              <TextField size={size} label="Read-only" value="Shown, not editable" readOnly />
              <TextField size={size} label="Loading" value={text} onChange={(e) => setText(e.target.value)} loading />
              <TextField size={size} label="Leading icon and clear button" icon="mail" clearable value={text} onChange={(e) => setText(e.target.value)} />
              <TextField size={size} label="Prefix and suffix" prefix="NP" suffix="km" value={count} onChange={(e) => setCount(e.target.value)} />
            </Row>
            <Row title="Kinds">
              <PasswordField size={size} label="Password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} hint="Show or hide with the eye button" data-testid={`kit-password-${size}`} />
              <NumberField size={size} label="Number" value={count} onChange={(e) => setCount(e.target.value)} hint="Whole number" />
              <NumberField size={size} label="Number with a unit" decimal suffix="%" value={percent} onChange={(e) => setPercent(e.target.value)} />
              <MoneyField size={size} label="Money" value={amount} onChange={(e) => setAmount(e.target.value)} onPaisaChange={setPaisa} hint={`Whole paisa out: ${paisa ?? 'not an amount'}`} data-testid={`kit-money-${size}`} />
              <MoneyField size={size} label="Money, with an error" value="12x" onChange={() => {}} error="The amount must be an amount in rupees, e.g. 1500 or 1500.50" />
              <PhoneField size={size} label="Phone" value={phone} onChange={setPhone} hint={`E.164 out: ${phone || 'empty'}`} data-testid={`kit-phone-${size}`} />
              <PhoneField size={size} label="Phone, disabled" value="+9779800000000" onChange={() => {}} disabled />
              <SearchField size={size} label="Search" placeholder="Name or plate" value={search} onChange={(e) => setSearch(e.target.value)} onSearch={setSearched} hint={searched ? `Searched for “${searched}”` : 'Runs on Enter or the arrow'} data-testid={`kit-search-${size}`} />
            </Row>
            <Row title="Text area">
              <TextArea size={size} label="Notes" placeholder="Anything the driver should know" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} hint="Up to 500 characters" />
              <TextArea size={size} label="With an error" value={notes} onChange={(e) => setNotes(e.target.value)} error={ERROR} />
              <TextArea size={size} label="Disabled" value="Cannot be changed" disabled readOnly />
              <TextArea size={size} label="Read-only" value="Shown, not editable" readOnly />
            </Row>
          </>
        )}
      </Section>

      <Section id="select" title="Select" note="A custom list: arrows, Home, End and typing move, Enter chooses, Escape closes. Long lists get a filter box. A bottom sheet on phones.">
        {(size) => (
          <>
            <Row title="Single choice">
              <Select size={size} label="Short list" options={ENGINES} value={engine} onChange={setEngine} hint="One option is disabled" data-testid={`kit-select-${size}`} />
              <Select size={size} label="Long list with a filter" icon="pin" options={CITIES} value={city} onChange={setCity} placeholder="Select a city" data-testid={`kit-select-search-${size}`} />
              <Select size={size} label="With an error" options={CITIES} value={city} onChange={setCity} placeholder="Select a city" error={ERROR} required />
              <Select size={size} label="Disabled" options={ENGINES} value="PETROL" onChange={() => {}} disabled />
              <Select size={size} label="Read-only" options={ENGINES} value="PETROL" onChange={() => {}} readOnly />
              <Select size={size} label="Loading" options={[]} value="" onChange={() => {}} loading placeholder="Loading cities…" />
              <Select size={size} label="Nothing to choose" options={[]} value="" onChange={() => {}} placeholder="No cities yet" />
              <TimePicker size={size} label="Time (half-hour slots)" value={time} onChange={setTime} data-testid={`kit-time-${size}`} />
            </Row>
            <Row title="Several choices">
              <MultiSelect size={size} label="Multi-select" options={ENGINES} value={engines} onChange={setEngines} placeholder="Any engine" data-testid={`kit-multi-${size}`} />
              <MultiSelect size={size} label="Multi-select with a filter" options={CITIES} value={[]} onChange={() => {}} placeholder="Any city" searchable />
              <MultiSelect size={size} label="With an error" options={ENGINES} value={[]} onChange={() => {}} error={ERROR} />
              <MultiSelect size={size} label="Disabled" options={ENGINES} value={['DIESEL']} onChange={() => {}} disabled />
            </Row>
            <Row title="Place search">
              <LocationAutocomplete size={size} label="Place" placeholder="City, airport or hotel" value={place} onChange={setPlace} testId={`kit-place-${size}`} />
              <LocationAutocomplete size={size} label="With an error" placeholder="City, airport or hotel" value={null} onChange={() => {}} error={ERROR} />
              <LocationAutocomplete size={size} label="Disabled" value={null} onChange={() => {}} disabled disabledText="No destination" />
            </Row>
          </>
        )}
      </Section>

      <Section id="dates" title="Dates and times" note="Kathmandu time everywhere. Type a date or pick it; arrows move by day and week, Page Up and Page Down by month.">
        {(size) => (
          <>
            <Row title="Date">
              <DatePicker size={size} label="Date" value={day} onChange={setDay} hint={`Value: ${day || 'empty'}`} data-testid={`kit-date-${size}`} />
              <DatePicker size={size} label="With an error" value={day} onChange={setDay} error={ERROR} required />
              <DatePicker size={size} label="Disabled" value="2027-03-01" onChange={() => {}} disabled />
              <DatePicker size={size} label="Read-only" value="2027-03-01" onChange={() => {}} readOnly />
            </Row>
            <Row title="Date range">
              <DateRangePicker size={size} wrapClassName="xl:col-span-2" label="Date range" value={range} onChange={setRange} hint={`Value: ${range.from || '…'} to ${range.to || '…'}`} fromTestId={`kit-range-from-${size}`} toTestId={`kit-range-to-${size}`} />
              <DateRangePicker size={size} wrapClassName="xl:col-span-2" label="With an error" value={range} onChange={setRange} error="The range must end on or after the day it starts" />
              <DateRangePicker size={size} wrapClassName="xl:col-span-2" label="Disabled" value={{ from: '2027-03-01', to: '2027-03-07' }} onChange={() => {}} disabled />
              <DateRangePicker size={size} wrapClassName="xl:col-span-2" label="Read-only" value={{ from: '2027-03-01', to: '2027-03-07' }} onChange={() => {}} readOnly />
            </Row>
            <Row title="Date and time">
              <DateTimePicker size={size} label="Pick only (booking flow)" value={when} onChange={setWhen} hint="Half-hour slots" testId={`kit-datetime-${size}`} />
              <DateTimePicker size={size} label="Type or pick (staff)" editable value={typedWhen} onChange={setTypedWhen} hint="To the minute when typed" testId={`kit-datetime-typed-${size}`} />
              <DateTimePicker size={size} label="With an error" value={when} onChange={setWhen} error={ERROR} required />
              <DateTimePicker size={size} label="Disabled" value={null} onChange={() => {}} disabled disabledText="N/A" />
            </Row>
          </>
        )}
      </Section>

      <Section id="choices" title="Check boxes, radios and switches">
        {(size) => (
          <>
            <Row title="Check box">
              <Checkbox size={size} label="Checked" checked={agree} onChange={(e) => setAgree(e.target.checked)} data-testid={`kit-checkbox-${size}`} />
              <Checkbox size={size} label="With a description" description="Smaller text under the label" checked={!agree} onChange={(e) => setAgree(!e.target.checked)} />
              <Checkbox size={size} label="With an error" checked={false} onChange={() => {}} error="You need to tick this" />
              <div>
                <Checkbox size={size} label="Disabled" checked={false} onChange={() => {}} disabled />
                <Checkbox size={size} label="Disabled, checked" checked onChange={() => {}} disabled />
              </div>
              <CheckboxGroup size={size} label="Check-box group" options={ENGINES} value={engines} onChange={setEngines} hint="The value is the list of ticked options" />
            </Row>
            <Row title="Radio">
              <RadioGroup
                size={size}
                label="Radio group"
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'price_asc', label: 'Price: low to high' },
                  { value: 'price_desc', label: 'Price: high to low' },
                  { value: 'year_desc', label: 'Newest first', disabled: true },
                ]}
              />
              <RadioGroup
                size={size}
                label="Inline, with an error"
                inline
                value=""
                onChange={() => {}}
                error="Choose one"
                options={[
                  { value: 'yes', label: 'Yes' },
                  { value: 'no', label: 'No' },
                ]}
              />
              <div>
                <Radio size={size} label="Single radio" name={`kit-single-${size}`} checked onChange={() => {}} />
                <Radio size={size} label="Disabled" name={`kit-single-${size}`} checked={false} onChange={() => {}} disabled />
              </div>
              <div className="flex flex-col gap-2" role="group" aria-label="Radio cards">
                <RadioCard name={`kit-method-${size}`} value="CASH" checked={method === 'CASH'} onChange={setMethod} title="Cash" description="Pay the driver on the day." icon="wallet" />
                <RadioCard name={`kit-method-${size}`} value="CONNECT_IPS" checked={method === 'CONNECT_IPS'} onChange={setMethod} title="connectIPS" description="Pay now from your bank." icon="shield" />
                <RadioCard name={`kit-method-${size}`} value="CARD" checked={false} onChange={() => {}} title="Card" description="Not available" disabled />
              </div>
            </Row>
            <Row title="Segmented control and switch">
              <SegmentedControl
                size={size}
                label="Where to send the code"
                value={channel}
                onChange={setChannel}
                options={[
                  { value: 'email', label: 'Email address' },
                  { value: 'phone', label: 'Phone number' },
                ]}
              />
              <SegmentedControl
                size={size}
                label="Report"
                variant="pills"
                value={report}
                onChange={setReport}
                options={[
                  { value: 'bookings', label: 'Bookings' },
                  { value: 'revenue', label: 'Revenue' },
                  { value: 'refunds', label: 'Refunds', disabled: true },
                ]}
              />
              <div className="flex flex-col">
                <Switch size={size} label="Switch" checked={on} onChange={setOn} testId={`kit-switch-${size}`} />
                <Switch size={size} label="With a description" description="Takes effect at once" checked={!on} onChange={(v) => setOn(!v)} />
              </div>
              <div className="flex flex-col">
                <Switch size={size} label="Disabled" checked={false} onChange={() => {}} disabled />
                <Switch size={size} label="Saving" checked onChange={() => {}} loading />
              </div>
            </Row>
          </>
        )}
      </Section>

      <Section id="files" title="File upload" note="Choose with the button or drop a file on the zone. A real file input lies underneath.">
        {(size) => (
          <Row title="States">
            <FileUpload size={size} label="Drop zone" file={file} onChange={setFile} accept={['image/jpeg', 'image/png', 'image/webp', 'application/pdf']} formats="JPEG, PNG, WebP or PDF, up to 5 MB." testId={`kit-file-${size}`} />
            <FileUpload size={size} label="With an error" file={null} onChange={() => {}} error="Use a JPEG, PNG, WebP or PDF file" formats="JPEG, PNG, WebP or PDF, up to 5 MB." />
            <FileUpload size={size} label="Disabled" file={null} onChange={() => {}} disabled formats="JPEG, PNG, WebP or PDF, up to 5 MB." />
            <div className="flex flex-wrap items-start gap-3">
              <FileUpload size={size} variant="button" label="Upload photo" hideLabel action="Upload photo" file={null} onChange={() => {}} />
              <FileUpload size={size} variant="button" label="Uploading" hideLabel action="Uploading" file={null} onChange={() => {}} loading />
            </div>
          </Row>
        )}
      </Section>

      <Panel title="Controls beside buttons" className="mb-5" testId="ui-kit-buttons">
        <p className="-mt-2 mb-4 text-sm text-secondary">A field and the button next to it are the same height at each size.</p>
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <TextField label="Promo code" placeholder="Promo code" icon="tag" value={empty} onChange={(e) => setEmpty(e.target.value)} wrapClassName="w-full sm:w-64" />
            <Select label="City" options={CITIES} value={city} onChange={setCity} placeholder="Select a city" wrapClassName="w-full sm:w-52" />
            <Button>Apply</Button>
            <Button variant="outline">Clear</Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <SearchField size="sm" label="Search" placeholder="Name or plate" value={search} onChange={(e) => setSearch(e.target.value)} wrapClassName="w-full sm:w-64" />
            <Select size="sm" label="Status" options={ENGINES} value={engine} onChange={setEngine} wrapClassName="w-full sm:w-44" />
            <DateRangePicker size="sm" label="Dates" value={range} onChange={setRange} wrapClassName="w-full sm:w-72" />
            <Button size="sm">Apply</Button>
            <Button size="sm" variant="ghost">
              Clear
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
