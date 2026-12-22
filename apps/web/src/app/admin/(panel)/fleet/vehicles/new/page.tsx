'use client';

import { useRouter } from 'next/navigation';
import { PageHeader, Panel } from '@/components/admin/kit';
import { Require } from '@/components/admin/session';
import { VehicleForm } from '@/components/admin/vehicle-form';
import { useToast } from '@/components/ui/toast';

export default function NewVehiclePage() {
  const router = useRouter();
  const toast = useToast();
  return (
    <>
      <PageHeader title="Add a vehicle" back={{ href: '/admin/fleet/vehicles', label: 'All vehicles' }} />
      <Require permission="vehicles.manage">
        <Panel>
          <VehicleForm
            onSaved={(v) => {
              toast('Vehicle created. It is inactive until you activate it.', 'success');
              router.push(`/admin/fleet/vehicles/${v.id}`);
            }}
          />
        </Panel>
      </Require>
    </>
  );
}
