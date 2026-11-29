import React from 'react';
import { useSaySeeStore } from '../../store/useSaySeeStore';
import { isMobileOrStoreRuntime } from '../../store/slices/storeSharedRefs';
import { LoungeCustomSettingsHeader } from '../../components/LoungeView';
import { GhostSecretaryFirstGuard } from '../../components/GhostSecretaryFirstGuard';
import { DeviceIntegrationBeforeAfterShowcase } from './DeviceIntegrationBeforeAfterShowcase';

export const PaidDeviceSyncPane: React.FC = () => {
  const { desktopTab, activeLoungeType, isStoreAppMode } = useSaySeeStore();
  const hidePricingForStore = Boolean(isStoreAppMode) || isMobileOrStoreRuntime();

  return (
    <>
      {desktopTab === 'sync' && (
        <div className="flex-1 w-full min-h-full bg-[#D8E1EC]">
          <main className="w-full max-w-[1160px] mx-auto px-4 sm:px-6 md:px-8 py-6 pb-20 flex flex-col gap-5">
            <GhostSecretaryFirstGuard>
              {activeLoungeType === 'personal' ? (
                <>
                  <DeviceIntegrationBeforeAfterShowcase isStoreAppMode={hidePricingForStore} />
                  <LoungeCustomSettingsHeader />
                </>
              ) : (
                <LoungeCustomSettingsHeader />
              )}
            </GhostSecretaryFirstGuard>
          </main>
        </div>
      )}
    </>
  );
};
