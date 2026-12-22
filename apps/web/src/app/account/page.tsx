import { redirect } from 'next/navigation';

export default function AccountIndex() {
  redirect('/account/bookings');
}
