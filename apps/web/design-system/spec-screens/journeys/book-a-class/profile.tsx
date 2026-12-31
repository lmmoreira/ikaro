import { useTranslations } from 'next-intl';
import type { HotsiteBusinessInfoResponse } from '@ikaro/types';
import { AboutModule } from '@/shells/hotsite/components/AboutModule';
import { ContactModule } from '@/shells/hotsite/components/ContactModule';
import { BrandedButton } from '@/shared/components/hotsite/branded-button';
import { HOTSITE_TENANTS } from '../../../shells/hotsite-frame';
import { TEAM } from './studio.fixture';
import { TextPanel } from './layout';

// The studio's public profile. No use case covers it, so its scope is open.

const BUSINESS: HotsiteBusinessInfoResponse = {
  ...HOTSITE_TENANTS.studio.business,
  address: {
    street: 'Rua das Flores',
    number: '142',
    neighborhood: 'Vila Mariana',
    city: 'São Paulo',
    state: 'SP',
    zipCode: '04101-000',
  },
};

const MODALITIES = ['pilates', 'yoga', 'massage'] as const;

function initials(name: string): string {
  return name
    .split(' ')
    .map((part) => part[0])
    .join('');
}

function Offer(): React.JSX.Element {
  const t = useTranslations('bookAClass.profile');
  return (
    <TextPanel label={t('offer')}>
      <ul className="flex flex-wrap gap-2">
        {MODALITIES.map((modality) => (
          <li
            key={modality}
            className="border px-3 py-1 text-sm"
            style={{ borderColor: 'var(--ba-field-border)', borderRadius: 'var(--ba-radius)' }}
          >
            {t(modality)}
          </li>
        ))}
      </ul>
    </TextPanel>
  );
}

function Team(): React.JSX.Element {
  const t = useTranslations('bookAClass.profile');
  return (
    <TextPanel label={t('team')}>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {TEAM.map((name) => (
          <li key={name} className="grid justify-items-center gap-1 text-center text-sm">
            <span
              aria-hidden="true"
              className="flex size-12 items-center justify-center rounded-full border font-semibold"
              style={{ borderColor: 'var(--ba-field-border)' }}
            >
              {initials(name)}
            </span>
            {name}
          </li>
        ))}
      </ul>
    </TextPanel>
  );
}

function Hours(): React.JSX.Element {
  const t = useTranslations('bookAClass.profile');
  return (
    <TextPanel label={t('hours')}>
      <details>
        <summary className="cursor-pointer text-sm">{t('summary')}</summary>
        <ul className="mt-2 text-sm">
          <li>{t('weekdays')}</li>
          <li>{t('saturday')}</li>
          <li>{t('sunday')}</li>
        </ul>
      </details>
    </TextPanel>
  );
}

export function ProfileScreen(): React.JSX.Element {
  const t = useTranslations('bookAClass.profile');
  return (
    <main
      className="min-h-screen"
      style={{ backgroundColor: 'var(--ba-background)', color: 'var(--ba-text)' }}
    >
      <div className="mx-auto grid max-w-xl gap-4 px-4 py-8">
        <header className="grid justify-items-center gap-2 text-center">
          <span
            aria-hidden="true"
            className="flex size-16 items-center justify-center rounded-full border text-2xl font-bold"
            style={{ borderColor: 'var(--ba-field-border)' }}
          >
            V
          </span>
          <h1 className="text-2xl font-bold">{HOTSITE_TENANTS.studio.name}</h1>
          <p className="text-sm">{t('tags')}</p>
        </header>
        <AboutModule
          slug={HOTSITE_TENANTS.studio.slug}
          data={{
            title: t('aboutTitle'),
            body: t('aboutBody'),
            imagePosition: 'left',
            variant: 'editorial',
          }}
        />
        <Offer />
        <Team />
        <Hours />
        <ContactModule
          slug={HOTSITE_TENANTS.studio.slug}
          business={BUSINESS}
          data={{
            title: t('contactTitle'),
            showAddress: true,
            showPhone: true,
            showWhatsapp: false,
            showEmail: true,
            showMap: false,
            displayStyle: 'list',
          }}
        />
        <div
          className="sticky bottom-0 flex gap-3 border-t py-3"
          style={{ backgroundColor: 'var(--ba-background)', borderColor: 'var(--ba-secondary)' }}
        >
          <BrandedButton className="flex-1" data-testid="see-agenda">
            {t('seeAgenda')}
          </BrandedButton>
          <BrandedButton variant="secondary">{t('contact')}</BrandedButton>
        </div>
      </div>
    </main>
  );
}
