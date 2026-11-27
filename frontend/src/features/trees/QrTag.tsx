import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Download, Printer } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';

const escapeXml = (s: string) => s.replace(/[<>&'"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]!);

/** Builds a standalone SVG label: QR code linking to the tree page, the tree code and species. */
function labelSvg(url: string, code: string, species: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const cell = 6;
  const size = n * cell;
  let path = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) path += `M${c * cell},${r * cell}h${cell}v${cell}h-${cell}z`;
  const pad = 24;
  const width = size + pad * 2;
  const height = size + pad * 2 + 74;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="Segoe UI, Roboto, Arial, sans-serif">
  <rect width="${width}" height="${height}" rx="16" fill="#ffffff" stroke="#18794e" stroke-width="3"/>
  <g transform="translate(${pad} ${pad})"><path d="${path}" fill="#141413"/></g>
  <text x="${width / 2}" y="${size + pad + 34}" text-anchor="middle" font-size="26" font-weight="700" fill="#141413">${escapeXml(code)}</text>
  <text x="${width / 2}" y="${size + pad + 58}" text-anchor="middle" font-size="15" fill="#52514e">${escapeXml(species.slice(0, 40))}</text>
  <text x="${width / 2}" y="${size + pad + 78}" text-anchor="middle" font-size="12" fill="#18794e">Scan to view · ArborGIS</text>
</svg>`;
}

export function QrTagModal({ open, onClose, code, species }: { open: boolean; onClose: () => void; code: string; species: string }) {
  const url = `${window.location.origin}/t/${code}`;
  const svg = useMemo(() => labelSvg(url, code, species), [url, code, species]);
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    a.download = `${code}-tag.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const print = () => {
    const w = window.open('', '_blank', 'width=480,height=640');
    if (!w) return;
    w.document.title = `${code} tag`;
    const img = w.document.createElement('img');
    img.src = dataUrl;
    img.style.width = '7cm';
    img.alt = `${code} tag`;
    w.document.body.style.margin = '1cm';
    w.document.body.appendChild(img);
    img.onload = () => {
      w.focus();
      w.print();
    };
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Tree tag"
      description="Attach this weatherproof tag to the tree. Anyone can scan it with a phone camera to open this record."
      footer={
        <>
          <Button icon={<Download />} onClick={download}>
            Download SVG
          </Button>
          <Button variant="primary" icon={<Printer />} onClick={print}>
            Print
          </Button>
        </>
      }
    >
      <div className="grid place-items-center rounded-lg bg-subtle p-6">
        <img src={dataUrl} alt={`QR tag for ${code}`} className="w-60 max-w-full" />
      </div>
      <p className="mt-3 break-all text-center text-[12.5px] text-ink-3">{url}</p>
    </Modal>
  );
}
