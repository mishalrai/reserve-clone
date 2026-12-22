import type { IconName } from '@/components/ui/icons';

export interface NavItem {
  key: string;
  label: string;
  href: string;
  /** The permission that makes this section visible. The server enforces it regardless. */
  permission: string;
  icon: IconName;
}

export interface NavGroup {
  label: string | null;
  items: NavItem[];
}

export const NAV: NavGroup[] = [
  { label: null, items: [{ key: 'dashboard', label: 'Dashboard', href: '/admin', permission: 'dashboard.view', icon: 'info' }] },
  { label: 'Operations', items: [
    { key: 'bookings', label: 'Bookings', href: '/admin/bookings', permission: 'bookings.view', icon: 'calendar' },
    { key: 'verification', label: 'Verification', href: '/admin/verification', permission: 'verification.review', icon: 'shield' },
  ] },
  { label: 'Fleet', items: [
    { key: 'vehicles', label: 'Vehicles', href: '/admin/fleet/vehicles', permission: 'vehicles.view', icon: 'car' },
    { key: 'suppliers', label: 'Suppliers', href: '/admin/fleet/suppliers', permission: 'vehicles.view', icon: 'user' },
    { key: 'drivers', label: 'Drivers', href: '/admin/fleet/drivers', permission: 'drivers.manage', icon: 'seat' },
  ] },
  { label: 'Catalogue & pricing', items: [
    { key: 'locations', label: 'Locations', href: '/admin/catalogue/locations', permission: 'catalog.manage', icon: 'pin' },
    { key: 'routes', label: 'Routes & fares', href: '/admin/catalogue/routes', permission: 'catalog.manage', icon: 'route' },
    { key: 'vehicle-types', label: 'Vehicle categories', href: '/admin/catalogue/vehicle-types', permission: 'catalog.manage', icon: 'gear' },
    { key: 'hourly-plans', label: 'Hourly plans', href: '/admin/catalogue/hourly-plans', permission: 'catalog.manage', icon: 'clock' },
    { key: 'tour-packages', label: 'Tour packages', href: '/admin/catalogue/tour-packages', permission: 'catalog.manage', icon: 'doc' },
    { key: 'hot-deals', label: 'Hot deals', href: '/admin/catalogue/hot-deals', permission: 'catalog.manage', icon: 'flame' },
  ] },
  { label: 'Finance', items: [
    { key: 'payments', label: 'Payments', href: '/admin/finance/payments', permission: 'payments.view', icon: 'wallet' },
    { key: 'refunds', label: 'Refunds', href: '/admin/finance/refunds', permission: 'refunds.view', icon: 'arrowRight' },
    { key: 'promotions', label: 'Promotions', href: '/admin/promotions', permission: 'promotions.manage', icon: 'tag' },
    { key: 'reports', label: 'Reports', href: '/admin/reports', permission: 'reports.view', icon: 'filter' },
  ] },
  { label: 'Content', items: [
    { key: 'pages', label: 'Pages', href: '/admin/content/pages', permission: 'content.manage', icon: 'doc' },
    { key: 'faqs', label: 'FAQs', href: '/admin/content/faqs', permission: 'content.manage', icon: 'info' },
    { key: 'newsletter', label: 'Newsletter', href: '/admin/content/newsletter', permission: 'content.manage', icon: 'mail' },
  ] },
  { label: 'System', items: [
    { key: 'users', label: 'Users', href: '/admin/users', permission: 'users.view', icon: 'user' },
    { key: 'audit', label: 'Audit log', href: '/admin/audit', permission: 'audit.view', icon: 'lock' },
    { key: 'settings', label: 'Settings', href: '/admin/settings', permission: 'settings.manage', icon: 'gear' },
  ] },
];
