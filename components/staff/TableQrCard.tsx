'use client';

import React, { useMemo } from 'react';
import Image from 'next/image';
import { generateQrSvgUri } from '@/lib/qrCode';
import type { DiningTable } from '@/lib/diningTables';

interface TableQrCardProps {
  table: DiningTable;
  origin: string;
  compact?: boolean;
}

export function getTableQrUrl(table: DiningTable, origin: string): string {
  const token = table.qr_token?.trim() || '';
  if (!token) return '';
  return `${origin.replace(/\/+$/, '')}/guest/table/${encodeURIComponent(token)}`;
}

export function TableQrCard({ table, origin, compact = false }: TableQrCardProps) {
  const qrUrl = useMemo(() => getTableQrUrl(table, origin), [table, origin]);

  const { svgDataUri, error } = useMemo(() => {
    if (!qrUrl) {
      return {
        svgDataUri: '',
        error: 'Missing QR token for this table. Regenerate QR token before printing.',
      };
    }
    try {
      return { svgDataUri: generateQrSvgUri(qrUrl, compact ? 200 : 260), error: '' };
    } catch (err) {
      return {
        svgDataUri: '',
        error: err instanceof Error ? err.message : 'Unable to encode table QR code.',
      };
    }
  }, [qrUrl, compact]);

  return (
    <div
      className={`rounded-3xl bg-gradient-to-b from-[#163D32] via-[#0F2D24] to-[#0A1F18] text-[#F5F0E6] text-center shadow-xl border-4 border-[#C5A46D]/45 break-inside-avoid print:break-inside-avoid print:shadow-none ${
        compact ? 'p-5 space-y-3' : 'p-6 space-y-4'
      }`}
    >
      <div className="space-y-1">
        <div
          className={`mx-auto rounded-xl bg-black/30 border border-[#C5A46D]/30 overflow-hidden flex items-center justify-center p-1 ${
            compact ? 'w-11 h-11' : 'w-14 h-14'
          }`}
        >
          <Image
            src="/tule-resort-logo.png"
            alt="Tule Resort Logo"
            width={compact ? 44 : 56}
            height={compact ? 44 : 56}
            className="w-full h-full object-contain"
          />
        </div>
        <p className="text-[10px] font-bold uppercase tracking-widest text-[#C5A46D]">
          TULE RESORT · HAWASSA
        </p>
        <h2
          className={`font-bold tracking-tight text-[#F5F0E6] font-display ${
            compact ? 'text-xl' : 'text-2xl'
          }`}
        >
          {table.table_number}
        </h2>
        <p className="text-xs text-[#E6DFD1]/90 font-medium">
          {table.section} · {table.capacity} Seats
        </p>
      </div>

      <div
        className={`mx-auto bg-white rounded-2xl p-2 shadow-inner flex items-center justify-center ${
          compact ? 'w-40 h-40' : 'w-52 h-52'
        }`}
      >
        {svgDataUri ? (
          <Image
            src={svgDataUri}
            alt={`QR code for ${table.table_number}`}
            width={compact ? 200 : 260}
            height={compact ? 200 : 260}
            unoptimized
            className="w-full h-full object-contain"
          />
        ) : (
          <div className="px-3 text-center text-xs font-semibold text-rose-700">{error}</div>
        )}
      </div>

      <div className="space-y-1">
        <p className="text-xs font-bold text-[#F5F0E6]">Scan to View Menu &amp; Order</p>
        <p className="text-[10px] text-[#E6DFD1]/80">
          No app download needed · Direct table service
        </p>
        <p className="text-[9px] font-mono text-[#C5A46D] pt-1 truncate opacity-90">
          {qrUrl || 'No QR token configured'}
        </p>
      </div>
    </div>
  );
}
