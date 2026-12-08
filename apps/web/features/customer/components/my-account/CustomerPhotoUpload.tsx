'use client';

import { FileDropzone } from '@/shared/components/ui/file-dropzone';
import { Label } from '@/shared/components/ui/label';
import { useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { createCustomerAttachmentSignedUrl } from '@/features/booking/api/customer';
import { uploadFileToSignedUrl } from '@/shared/lib/upload/upload-to-signed-url';
import { compressImage } from '@/shared/utils/compress-image';
import { Button } from '@/shared/components/ui/button';

interface CustomerPhotoUploadProps {
  readonly value: readonly string[];
  readonly onChange: (filePaths: string[]) => void;
  // Reports whether a selection of photos is still uploading: until each lands, `value` does not
  // hold it yet, so an unsaved-changes guard must count it.
  readonly onUploadingChange?: (uploading: boolean) => void;
}

type UploadStatus = 'uploading' | 'done' | 'error';

interface UploadItem {
  readonly id: string;
  readonly fileName: string;
  readonly previewUrl: string;
  readonly status: UploadStatus;
  readonly filePath?: string;
}

async function uploadFile(file: File): Promise<string> {
  const compressed = await compressImage(file);
  return uploadFileToSignedUrl(compressed, createCustomerAttachmentSignedUrl);
}

export function CustomerPhotoUpload({
  value,
  onChange,
  onUploadingChange,
}: CustomerPhotoUploadProps): React.JSX.Element {
  const t = useTranslations('customer.infoSubmit');
  const [items, setItems] = useState<UploadItem[]>([]);
  const inputId = useId();
  // Selections still in progress (a second one can start before the first ends).
  const selectionsInFlight = useRef(0);

  function statusLabel(status: UploadStatus): string {
    if (status === 'uploading') return t('photoUploading');
    if (status === 'done') return t('photoUploaded');
    return t('photoUploadError');
  }

  async function handleFilesSelected(event: React.ChangeEvent<HTMLInputElement>): Promise<void> {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';

    if (files.length === 0) return;

    selectionsInFlight.current += 1;
    onUploadingChange?.(true);
    try {
      let filePaths = [...value];
      for (const file of files) {
        const id = `${file.name}-${crypto.randomUUID()}`;
        const previewUrl = URL.createObjectURL(file);
        setItems((prev) => [...prev, { id, fileName: file.name, previewUrl, status: 'uploading' }]);

        try {
          const filePath = await uploadFile(file);
          filePaths = [...filePaths, filePath];
          onChange(filePaths);
          setItems((prev) =>
            prev.map((item) => (item.id === id ? { ...item, status: 'done', filePath } : item)),
          );
        } catch {
          setItems((prev) =>
            prev.map((item) => (item.id === id ? { ...item, status: 'error' } : item)),
          );
        }
      }
    } finally {
      selectionsInFlight.current -= 1;
      onUploadingChange?.(selectionsInFlight.current > 0);
    }
  }

  function handleRemove(id: string): void {
    const item = items.find((i) => i.id === id);
    setItems((prev) => prev.filter((i) => i.id !== id));
    if (!item) return;

    URL.revokeObjectURL(item.previewUrl);
    if (item.filePath) {
      onChange(value.filter((filePath) => filePath !== item.filePath));
    }
  }

  return (
    <div>
      <Label htmlFor={inputId}>{t('photoUploadTitle')}</Label>

      <FileDropzone
        id={inputId}
        multiple
        onChange={(event) => {
          void handleFilesSelected(event);
        }}
        title={t('photoClickToAdd')}
        hint={t('photoFormatHint')}
      />

      {items.length > 0 && (
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {items.map((item) => (
            <li key={item.id}>
              {/* eslint-disable-next-line @next/next/no-img-element -- local file previews use browser object URLs before upload */}
              <img
                src={item.previewUrl}
                alt={item.fileName}
                className="aspect-square w-full rounded-lg border border-gray-100 object-cover"
              />
              <p
                className={`mt-1 truncate text-xs ${
                  item.status === 'error' ? 'font-medium text-red-600' : 'text-gray-500'
                }`}
              >
                {statusLabel(item.status)}
              </p>
              {item.status !== 'uploading' && (
                <Button
                  type="button"
                  onClick={() => handleRemove(item.id)}
                  variant="link"
                  size="inline"
                  className="text-xs"
                >
                  {t('photoRemove')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
