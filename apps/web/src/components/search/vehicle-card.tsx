'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Icon, type IconName } from '@/components/ui/icons';
import { Badge, Row } from '@/components/ui/misc';
import { cn } from '@/lib/cn';
import { formatMoney } from '@/lib/money';
import { ENGINE_LABEL } from '@/lib/search';
import type { Price, ServiceTerms, Vehicle } from '@/lib/types';
import { VehiclePhoto } from './vehicle-art';

export const badgeTone = (badge: string) => (badge === 'Fuel' ? 'green' : badge === 'Driver' ? 'blue' : 'amber');

export function TermBadges({ badges }: { badges: string[] }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {badges.map((b) => (
        <Badge key={b} tone={badgeTone(b)}>
          {b}
        </Badge>
      ))}
    </span>
  );
}

export function Spec({ icon, children }: { icon: IconName; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-secondary">
      <Icon name={icon} size={16} />
      {children}
    </span>
  );
}

/** The amount before the standing discount, shown struck through when there is one. */
export const originalPaisa = (p: Price): number | null => (p.discountPaisa > 0 ? p.totalPaisa + p.discountPaisa : null);

export function PriceTag({ price, align = 'left' }: { price: Price; align?: 'left' | 'right' }) {
  const original = originalPaisa(price);
  return (
    <span className={cn('flex flex-col', align === 'right' && 'items-end')}>
      {original !== null && (
        <span className="text-sm text-secondary">
          <span className="sr-only">Was </span>
          <s data-testid="vehicle-original-price">{formatMoney(original)}</s>
        </span>
      )}
      <span className="text-xl font-extrabold" data-testid="vehicle-price">
        {original !== null && <span className="sr-only">Now </span>}
        {formatMoney(price.totalPaisa)}
      </span>
    </span>
  );
}

interface CardProps {
  vehicle: Vehicle;
  price: Price;
  terms: ServiceTerms;
  /** One line describing the trip, shown at the top of the information dialog. */
  tripLine: string;
  whenLine: string;
  selecting: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export function VehicleCard({ vehicle, price, terms, tripLine, whenLine, selecting, disabled, onSelect }: CardProps) {
  const [info, setInfo] = useState(false);
  return (
    <article className="flex flex-col rounded-card bg-surface p-4 shadow-card" data-testid="vehicle-card" data-vehicle-id={vehicle.id}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-lg font-bold" title={vehicle.name}>
            {vehicle.name}
          </h3>
          <p className="text-sm font-semibold text-secondary">{vehicle.vehicleType.name}</p>
        </div>
        <span className="flex shrink-0 items-center gap-2 text-xs font-semibold text-secondary" title={`Operated by ${vehicle.supplier.name}`}>
          {vehicle.supplier.logo?.startsWith('/api/') ? (
            <img src={vehicle.supplier.logo} alt="" className="size-8 rounded-btn bg-page object-contain" />
          ) : (
            <span className="flex size-8 items-center justify-center rounded-btn bg-tint text-primary" aria-hidden="true">
              {vehicle.supplier.name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="max-w-20 truncate">{vehicle.supplier.name}</span>
        </span>
      </header>

      <VehiclePhoto src={vehicle.images[0]} alt={`${vehicle.name}`} className="mt-3 aspect-[16/9] w-full" />

      <div className="mt-3">
        <TermBadges badges={terms.badges} />
      </div>
      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        <Spec icon="fuel">{ENGINE_LABEL[vehicle.engine]}</Spec>
        <Spec icon="calendar">{vehicle.year}</Spec>
        <Spec icon="seat">{vehicle.seats} seats</Spec>
        <Spec icon="gear">{vehicle.gear === 'AUTOMATIC' ? 'Automatic' : 'Manual'}</Spec>
      </div>

      <footer className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line/40 pt-4">
        <PriceTag price={price} />
        <span className="flex grow justify-end gap-2 [&>button]:grow sm:[&>button]:max-w-40">
          <Button variant="outline" onClick={() => setInfo(true)} data-testid="vehicle-info">
            View info
          </Button>
          <Button onClick={onSelect} loading={selecting} disabled={disabled} data-testid="vehicle-select">
            Select
          </Button>
        </span>
      </footer>

      <VehicleInfoDialog
        open={info}
        onClose={() => setInfo(false)}
        vehicle={vehicle}
        price={price}
        terms={terms}
        tripLine={tripLine}
        whenLine={whenLine}
        selecting={selecting}
        onSelect={() => {
          setInfo(false);
          onSelect();
        }}
      />
    </article>
  );
}

const TABS = [
  { id: 'vehicle', label: 'Vehicle information' },
  { id: 'cost', label: 'Cost breakdown' },
  { id: 'terms', label: 'Inclusions & exclusions' },
] as const;
type TabId = (typeof TABS)[number]['id'];

export function CostBreakdown({ price, promoLabel }: { price: Price; promoLabel?: string }) {
  return (
    <dl>
      <Row label="Transport cost">{formatMoney(price.transportPaisa)}</Row>
      <Row label="Pickup / drop-off charge">{formatMoney(price.pickupDropPaisa)}</Row>
      {price.discountPaisa > 0 && (
        <Row label="Discount">
          <span className="text-success">− {formatMoney(price.discountPaisa)}</span>
        </Row>
      )}
      {price.promoDiscountPaisa > 0 && (
        <Row label={promoLabel ?? 'Promo code'}>
          <span className="text-success">− {formatMoney(price.promoDiscountPaisa)}</span>
        </Row>
      )}
      {/* The divider sits on the row itself: a list of terms may only contain term/value groups. */}
      <Row label="Total price" strong className="mt-2 border-t border-line/50 pt-3">
        <span data-testid="price-total">{formatMoney(price.totalPaisa)}</span>
      </Row>
    </dl>
  );
}

export function TermsLists({ terms }: { terms: ServiceTerms }) {
  return (
    <div className="grid gap-6 sm:grid-cols-2">
      <div>
        <h4 className="text-sm font-bold text-success">Included</h4>
        <ul className="mt-2 flex flex-col gap-2">
          {terms.inclusions.map((t) => (
            <li key={t} className="flex gap-2 text-sm">
              <Icon name="check" size={16} className="mt-0.5 shrink-0 text-success" />
              {t}
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h4 className="text-sm font-bold text-danger">Not included</h4>
        <ul className="mt-2 flex flex-col gap-2">
          {terms.exclusions.map((t) => (
            <li key={t} className="flex gap-2 text-sm">
              <Icon name="close" size={16} className="mt-0.5 shrink-0 text-danger" />
              {t}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function VehicleInfoDialog({
  open,
  onClose,
  vehicle,
  price,
  terms,
  tripLine,
  whenLine,
  selecting,
  onSelect,
}: Omit<CardProps, 'disabled'> & { open: boolean; onClose: () => void }) {
  const [tab, setTab] = useState<TabId>('vehicle');
  const [shot, setShot] = useState(0);
  const images = vehicle.images.filter((i): i is string => typeof i === 'string' && i.startsWith('/api/')).slice(0, 8);

  const onTabKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const i = TABS.findIndex((t) => t.id === tab);
    const next = TABS[(i + (e.key === 'ArrowRight' ? 1 : -1) + TABS.length) % TABS.length]!;
    setTab(next.id);
    document.getElementById(`info-tab-${vehicle.id}-${next.id}`)?.focus();
  };

  return (
    <Dialog open={open} onClose={onClose} title={vehicle.name} size="lg" testId="vehicle-info-dialog">
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-card bg-tint/50 px-4 py-3">
        <div className="min-w-0">
          <p className="text-sm font-bold">{tripLine}</p>
          <p className="text-sm text-secondary">{whenLine}</p>
          <div className="mt-2">
            <TermBadges badges={terms.badges} />
          </div>
        </div>
        <div className="flex items-end gap-4">
          <PriceTag price={price} align="right" />
          <Button onClick={onSelect} loading={selecting} data-testid="vehicle-info-select">
            Select
          </Button>
        </div>
      </div>

      <div role="tablist" aria-label="Vehicle details" className="no-scrollbar relative mt-4 flex gap-1 overflow-x-auto border-b border-line/60" onKeyDown={onTabKey}>
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            id={`info-tab-${vehicle.id}-${t.id}`}
            aria-selected={tab === t.id}
            aria-controls={`info-panel-${vehicle.id}`}
            tabIndex={tab === t.id ? 0 : -1}
            onClick={() => setTab(t.id)}
            data-testid={`info-tab-${t.id}`}
            className={cn('-mb-px shrink-0 border-b-2 px-3 py-3 text-sm font-bold', tab === t.id ? 'border-primary text-primary' : 'border-transparent text-secondary hover:text-ink')}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div id={`info-panel-${vehicle.id}`} role="tabpanel" aria-labelledby={`info-tab-${vehicle.id}-${tab}`} tabIndex={0} className="pt-5">
        {tab === 'vehicle' && (
          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <VehiclePhoto src={images[shot] ?? null} alt={`${vehicle.name}, photo ${shot + 1}`} className="aspect-[16/10] w-full" />
              {images.length > 1 && (
                <div className="mt-2 grid grid-cols-4 gap-2">
                  {images.map((src, i) => (
                    <button key={src} type="button" onClick={() => setShot(i)} aria-label={`Show photo ${i + 1}`} aria-pressed={shot === i} className={cn('overflow-hidden rounded-btn border-2', shot === i ? 'border-primary' : 'border-transparent')}>
                      <img src={src} alt="" loading="lazy" className="aspect-[4/3] w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <dl>
                <Row label="Vehicle type">{vehicle.vehicleType.name}</Row>
                <Row label="Engine">{ENGINE_LABEL[vehicle.engine]}</Row>
                <Row label="Gear">{vehicle.gear === 'AUTOMATIC' ? 'Automatic' : 'Manual'}</Row>
                <Row label="Seats">{vehicle.seats}</Row>
                <Row label="Year of manufacture">{vehicle.year}</Row>
                {vehicle.color && <Row label="Colour">{vehicle.color}</Row>}
                <Row label="Operated by">{vehicle.supplier.name}</Row>
              </dl>
              {vehicle.features.length > 0 && (
                <>
                  <h4 className="mt-4 text-sm font-bold">Features</h4>
                  <ul className="mt-2 flex flex-wrap gap-1.5">
                    {vehicle.features.map((f) => (
                      <li key={f}>
                        <Badge>{f}</Badge>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          </div>
        )}
        {tab === 'cost' && (
          <div className="max-w-md">
            <CostBreakdown price={price} />
            {price.basis && <p className="mt-3 text-xs text-secondary">How the transport cost is worked out: {price.basis}.</p>}
          </div>
        )}
        {tab === 'terms' && <TermsLists terms={terms} />}
      </div>
    </Dialog>
  );
}
