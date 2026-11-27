import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Camera, ImageUp, RotateCcw, Trash2 } from 'lucide-react';
import type { PublicConfig, SessionUser } from '@shared/types';
import { ImageCropModal, type CropResult } from '@/components/domain/ImageCropModal';
import { Avatar } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { cn } from '@/components/ui/cn';
import { useConfirm, useToast } from '@/components/ui/feedback-context';
import { meQueryKey } from '@/hooks/auth';
import { LogoMark } from '@/layouts/Logo';
import { api, assetUrl, errorMessage } from '@/services/api';
import { usePublicConfig } from '@/services/queries';

const ACCEPT = 'image/jpeg,image/png,image/webp';

/** The original image and the chosen square, as the upload endpoints expect them. */
function cropForm(result: CropResult): FormData {
  const form = new FormData();
  form.append('crop', JSON.stringify(result.crop));
  form.append('image', result.blob, result.fileName);
  return form;
}

/** File input + drop target state shared by the photo and logo editors. */
function useImagePicker() {
  const toast = useToast();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (/\.(heic|heif)$/i.test(f.name) || /^image\/hei[cf]/.test(f.type)) {
      toast.error('HEIC photos cannot be opened here. Share or export the photo as JPEG first.');
      return;
    }
    if (!/^image\/(jpeg|png|webp|gif|avif)$/.test(f.type)) {
      toast.error('Choose a JPEG, PNG or WebP image.');
      return;
    }
    setFile(f);
  };
  const field = (
    <input
      ref={input}
      type="file"
      accept={ACCEPT}
      className="sr-only"
      tabIndex={-1}
      aria-hidden
      onChange={(e) => {
        pick(e.target.files?.[0]);
        e.target.value = '';
      }}
    />
  );
  return { file, pick, clear: () => setFile(null), open: () => input.current?.click(), field };
}

/** The round image: click to choose a file, or drop one on it. */
function ImageTarget({ label, onOpen, onDropFile, children }: { label: string; onOpen: () => void; onDropFile: (file: File | undefined) => void; children: ReactNode }) {
  const [over, setOver] = useState(false);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    onDropFile(e.dataTransfer.files[0]);
  };
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onOpen}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={onDrop}
      className={cn(
        'group relative size-24 shrink-0 rounded-full shadow-md ring-4 transition-[box-shadow,transform] duration-200 hover:scale-[1.03] active:scale-95',
        over ? 'scale-105 ring-accent' : 'ring-surface',
      )}
    >
      {children}
      <span className="absolute inset-0 grid place-items-center rounded-full bg-black/45 text-white opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-focus-visible:opacity-100">
        <Camera className="size-6" aria-hidden />
      </span>
    </button>
  );
}

/** Profile photo: upload, crop to a circle, remove. Updates the avatar everywhere at once. */
export function AvatarEditor({ user }: { user: SessionUser }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const picker = useImagePicker();
  const [removing, setRemoving] = useState(false);

  const save = async (result: CropResult) => {
    try {
      const { user: updated } = await api.upload<{ user: SessionUser }>('/api/account/avatar', cropForm(result));
      qc.setQueryData(meQueryKey, updated);
      picker.clear();
      toast.success('Profile photo updated.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const remove = async () => {
    if (!(await confirm({ title: 'Remove your profile photo?', message: 'Your initials will be shown instead.', confirmLabel: 'Remove' }))) return;
    setRemoving(true);
    try {
      const { user: updated } = await api.del<{ user: SessionUser }>('/api/account/avatar');
      qc.setQueryData(meQueryKey, updated);
      toast.success('Profile photo removed.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <ImageTarget label="Change profile photo" onOpen={picker.open} onDropFile={picker.pick}>
        <Avatar key={user.avatarUrl ?? 'initials'} name={user.fullName} src={assetUrl(user.avatarUrl)} className="size-24 animate-pop text-2xl" />
      </ImageTarget>
      <div className="text-center sm:text-left">
        <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
          <Button size="sm" variant="primary" icon={<ImageUp />} onClick={picker.open}>
            {user.avatarUrl ? 'Change photo' : 'Upload photo'}
          </Button>
          {user.avatarUrl && (
            <Button size="sm" variant="ghost" icon={<Trash2 />} loading={removing} onClick={() => void remove()}>
              Remove
            </Button>
          )}
        </div>
        <p className="mt-2 text-[12.5px] text-ink-3">JPG, PNG or WebP – or drop an image on the circle.</p>
      </div>
      {picker.field}
      <ImageCropModal file={picker.file} title="Profile photo" saveLabel="Save photo" onCancel={picker.clear} onSave={save} onPickAnother={picker.pick} />
    </div>
  );
}

/** System logo (administrators): upload and crop, or go back to the built-in logo. */
export function LogoEditor() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirm = useConfirm();
  const picker = useImagePicker();
  const logoUrl = usePublicConfig().data?.logoUrl ?? null;
  const [resetting, setResetting] = useState(false);

  const setLogo = (url: string | null) => {
    qc.setQueryData<PublicConfig>(['config'], (c) => (c ? { ...c, logoUrl: url } : c));
    void qc.invalidateQueries({ queryKey: ['config'] });
  };
  const save = async (result: CropResult) => {
    try {
      const res = await api.upload<{ logoUrl: string }>('/api/branding/logo', cropForm(result));
      setLogo(res.logoUrl);
      picker.clear();
      toast.success('Logo updated on the public site and the Admin Panel.');
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };
  const reset = async () => {
    if (!(await confirm({ title: 'Use the default logo?', message: 'The uploaded logo will be removed.', confirmLabel: 'Use default' }))) return;
    setResetting(true);
    try {
      await api.del('/api/branding/logo');
      setLogo(null);
      toast.success('The default logo is back.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col items-center gap-5 sm:flex-row">
        <ImageTarget label="Change system logo" onOpen={picker.open} onDropFile={picker.pick}>
          <LogoMark key={logoUrl ?? 'default'} className="size-24 animate-pop" />
        </ImageTarget>
        <div className="text-center sm:text-left">
          <div className="flex flex-wrap justify-center gap-2 sm:justify-start">
            <Button size="sm" variant="primary" icon={<ImageUp />} onClick={picker.open}>
              Upload logo
            </Button>
            {logoUrl && (
              <Button size="sm" variant="ghost" icon={<RotateCcw />} loading={resetting} onClick={() => void reset()}>
                Use default
              </Button>
            )}
          </div>
          <p className="mt-2 text-[12.5px] text-ink-3">A square image works best – PNG keeps a transparent background.</p>
        </div>
      </div>
      {/* How it looks on both surfaces. */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="flex items-center gap-2.5 rounded-lg border border-line bg-canvas px-4 py-3">
          <LogoMark />
          <span className="text-[15px] font-semibold text-ink">ArborGIS</span>
          <span className="ml-auto text-[11.5px] text-ink-3">Public site</span>
        </div>
        <div className="flex items-center gap-2.5 rounded-lg bg-[var(--side-bg)] px-4 py-3">
          <LogoMark />
          <span className="text-[15px] font-semibold text-[var(--side-fg)]">ArborGIS</span>
          <span className="ml-auto text-[11.5px] text-[var(--side-muted)]">Admin Panel</span>
        </div>
      </div>
      {picker.field}
      <ImageCropModal file={picker.file} title="System logo" saveLabel="Save logo" onCancel={picker.clear} onSave={save} onPickAnother={picker.pick} />
    </div>
  );
}
