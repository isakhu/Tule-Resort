'use client';

import React, { useEffect, useId } from 'react';
import { Clock, Layers, Printer, Receipt, Utensils, X } from 'lucide-react';

export interface PrintableOrderItem {
  name: string;
  quantity: number;
  price?: number;
  category?: string;
}

export interface PrintableOrderDetails {
  id: string;
  orderNumber: string;
  tableLabel: string;
  section?: string | null;
  orderType?: string;
  guestName?: string | null;
  guestCount?: number;
  station?: string;
  statusLabel: string;
  placedTime?: string;
  elapsedMinutes: number;
  notes?: string;
  total?: number;
  items: PrintableOrderItem[];
}

interface OrderTicketModalProps {
  order: PrintableOrderDetails | null;
  mode: 'dispatch' | 'kitchen';
  busy?: boolean;
  onClose: () => void;
  actionSlot?: React.ReactNode;
}

export function OrderTicketModal({
  order,
  mode,
  busy = false,
  onClose,
  actionSlot,
}: OrderTicketModalProps) {
  const titleId = useId();

  useEffect(() => {
    if (!order) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [order, busy, onClose]);

  useEffect(() => {
    const cleanPrint = () => {
      document.body.classList.remove('printing-order-ticket');
    };
    window.addEventListener('afterprint', cleanPrint);
    return () => {
      window.removeEventListener('afterprint', cleanPrint);
      cleanPrint();
    };
  }, []);

  if (!order) return null;

  const triggerPrint = () => {
    document.body.classList.add('printing-order-ticket');
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.print();
      });
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0F2D24]/70 backdrop-blur-sm print:static print:inset-auto print:p-0 print:bg-white"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-lg max-h-[92dvh] flex flex-col rounded-3xl bg-white shadow-2xl border border-[#E6DFD1] overflow-hidden animate-in zoom-in-95 print:max-h-none print:shadow-none print:border-none"
      >
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-b border-[#E6DFD1] bg-[#F5F0E6]/60 print:hidden">
          <div className="flex items-center gap-2.5">
            <div className="h-9 w-9 rounded-xl bg-[#163D32] text-[#C5A46D] flex items-center justify-center">
              {mode === 'kitchen' ? (
                <Utensils className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Receipt className="h-4 w-4" aria-hidden="true" />
              )}
            </div>
            <div>
              <h2 id={titleId} className="font-display text-lg font-semibold text-[#163D32]">
                {mode === 'kitchen' ? 'Kitchen Prep Ticket' : 'Order Dispatch Slip'} ·{' '}
                {order.orderNumber}
              </h2>
              <p className="text-[11px] font-semibold text-[#52645D]">{order.tableLabel}</p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close order details"
            onClick={onClose}
            className="p-1.5 rounded-xl text-[#52645D] hover:bg-white hover:text-[#163D32] cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 print:overflow-visible print:p-0">
          <div
            id="printable-order-ticket"
            className="rounded-2xl border border-[#E6DFD1] bg-[#F5F0E6]/45 p-5 space-y-4 text-[#26312D]"
          >
            <div className="flex items-start justify-between gap-3 border-b border-dashed border-[#D5CCB9] pb-3">
              <div>
                <p className="text-[10px] font-black uppercase tracking-[.22em] text-[#7A5A27]">
                  Tule Resort · Hawassa
                </p>
                <p className="font-display text-2xl font-bold text-[#163D32] mt-0.5">
                  {order.orderNumber}
                </p>
                <p className="text-xs font-bold text-[#163D32] flex items-center gap-1.5 mt-1">
                  <Layers className="h-3.5 w-3.5 text-[#7A5A27]" aria-hidden="true" />
                  {order.tableLabel}
                  {order.section ? ` (${order.section})` : ''}
                </p>
              </div>

              <div className="text-right space-y-1">
                <span className="inline-block rounded-full border border-[#C5A46D]/40 bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#163D32]">
                  {order.statusLabel}
                </span>
                <p className="text-[11px] font-semibold text-[#52645D] flex items-center justify-end gap-1">
                  <Clock className="h-3 w-3 text-[#7A5A27]" aria-hidden="true" />
                  {order.elapsedMinutes}m {order.placedTime ? `· ${order.placedTime}` : ''}
                </p>
                {order.station && (
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#7A5A27]">
                    {order.station}
                  </p>
                )}
              </div>
            </div>

            {(order.guestName || order.orderType) && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#52645D]">
                {order.guestName && (
                  <span>
                    Guest: <strong className="text-[#163D32]">{order.guestName}</strong>
                  </span>
                )}
                {order.orderType && (
                  <span>
                    Service: <strong className="text-[#163D32]">{order.orderType}</strong>
                  </span>
                )}
              </div>
            )}

            <div className="space-y-2">
              <p className="text-[10px] font-black uppercase tracking-[.2em] text-[#52645D]">
                Ticket Items ({order.items.reduce((acc, i) => acc + i.quantity, 0)})
              </p>
              <div className="divide-y divide-[#E6DFD1] rounded-xl border border-[#E6DFD1] bg-white">
                {order.items.map((item, idx) => (
                  <div
                    key={`${order.id}-item-${idx}`}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-[#163D32]">
                        <span className="inline-block min-w-[26px] text-[#7A5A27]">
                          {item.quantity}×
                        </span>
                        {item.name}
                      </p>
                      {item.category && (
                        <p className="text-[10px] font-semibold text-[#52645D] pl-[26px]">
                          {item.category}
                        </p>
                      )}
                    </div>
                    {mode === 'dispatch' && typeof item.price === 'number' && (
                      <span className="shrink-0 font-bold text-[#163D32]">
                        {(item.price * item.quantity).toLocaleString()} ETB
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {order.notes && (
              <div className="rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs font-semibold text-amber-950">
                <span className="block text-[10px] font-black uppercase tracking-wider text-amber-800 mb-0.5">
                  Special Instructions / Notes
                </span>
                {order.notes}
              </div>
            )}

            {mode === 'dispatch' && typeof order.total === 'number' && (
              <div className="flex items-center justify-between border-t border-dashed border-[#D5CCB9] pt-3">
                <span className="text-xs font-bold uppercase tracking-wider text-[#52645D]">
                  Order Total
                </span>
                <span className="font-display text-2xl font-bold text-[#163D32]">
                  {order.total.toLocaleString()} <span className="text-xs font-sans">ETB</span>
                </span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4 border-t border-[#E6DFD1] bg-white print:hidden">
          <div className="flex flex-wrap items-center gap-2">{actionSlot}</div>
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={triggerPrint}
              className="flex items-center gap-2 rounded-xl border border-[#D5CCB9] bg-white px-4 py-2 text-xs font-bold text-[#163D32] hover:bg-[#F5F0E6] cursor-pointer"
            >
              <Printer className="h-4 w-4 text-[#7A5A27]" aria-hidden="true" />
              Print Ticket
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-[#163D32] hover:bg-[#0F2D24] px-4 py-2 text-xs font-bold text-[#F5F0E6] cursor-pointer"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
