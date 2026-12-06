import React, { useEffect, useRef } from 'react';

interface AdSlotProps {
  slot?: string;
  label?: string;
  className?: string;
}

declare global {
  interface Window {
    adsbygoogle?: unknown[];
  }
}

/** Publisher ID; the AdSense loader script itself is in index.html. */
const DEFAULT_ADSENSE_CLIENT = 'ca-pub-9480924802937233';

/**
 * A manual AdSense ad unit. Renders nothing until an ad slot ID is configured
 * (VITE_ADSENSE_SLOT_DEFAULT or the `slot` prop). Auto ads need no slot.
 */
const AdSlot: React.FC<AdSlotProps> = ({ slot, label = 'Advertisement', className = '' }) => {
  const clientId = import.meta.env.VITE_ADSENSE_CLIENT || DEFAULT_ADSENSE_CLIENT;
  const slotId = slot || import.meta.env.VITE_ADSENSE_SLOT_DEFAULT;
  const insRef = useRef<HTMLModElement>(null);

  useEffect(() => {
    const ins = insRef.current;
    // Ask AdSense to fill this unit once; skip if it is already filled.
    if (!ins || ins.getAttribute('data-adsbygoogle-status')) return;
    try {
      (window.adsbygoogle = window.adsbygoogle || []).push({});
    } catch {
      /* ad blocked or script not loaded */
    }
  }, [clientId, slotId]);

  if (!clientId || !slotId) {
    return null;
  }

  return (
    <div className={`ad-slot min-h-[90px] ${className}`} aria-label={label}>
      <ins
        ref={insRef}
        className="adsbygoogle block w-full"
        style={{ display: 'block' }}
        data-ad-client={clientId}
        data-ad-slot={slotId}
        data-ad-format="auto"
        data-full-width-responsive="true"
      />
    </div>
  );
};

export default AdSlot;
