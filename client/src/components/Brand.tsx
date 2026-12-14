import { useState, type ReactNode } from 'react';
import { CardView } from './Card';
import { ChevronLeft, GlobeIcon } from './Icons';
import { LanguageSheet } from '../table/Sheets';
import { useT } from '../useT';

/** Two cards and the name, at the top of the account and home screens. */
export function Brand({ big = false }: { big?: boolean }) {
  const t = useT();
  return (
    <div className={`brand ${big ? 'big' : ''}`}>
      <div className="brand-cards" aria-hidden>
        <CardView w={56} h={78} card={null} label="" className="brand-back" />
        <CardView w={56} h={78} card={{ id: -1, rank: 8, suit: 'H' }} label="" className="brand-face" />
      </div>
      <h1 className="brand-title">{t('app.title')}</h1>
    </div>
  );
}

/** Opens the language sheet. */
export function LangButton() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-icon quiet" onClick={() => setOpen(true)} aria-label={t('menu.language')}>
        <GlobeIcon />
      </button>
      {open && <LanguageSheet onClose={() => setOpen(false)} />}
    </>
  );
}

/** Top bar of a screen: optional back button, optional title, language button on the right. */
export function TopBar({ onBack, backLabel, title, lang = true }: { onBack?: () => void; backLabel?: string; title?: ReactNode; lang?: boolean }) {
  const t = useT();
  return (
    <div className="topbar">
      {onBack && (
        <button type="button" className="btn-icon quiet" onClick={onBack} aria-label={backLabel ?? t('btn.back')}>
          <ChevronLeft />
        </button>
      )}
      {title && <h1 className="topbar-title">{title}</h1>}
      <span className="topbar-gap" />
      {lang && <LangButton />}
    </div>
  );
}

/** "Signed in as NAME", with the name in bold. */
export function SignedIn({ name, children }: { name: string; children?: ReactNode }) {
  const t = useT();
  const [before, after = ''] = t('auth.signedInAs', { name: '\u0000' }).split('\u0000');
  return (
    <p className="signed-in">
      {before}
      <strong>{name}</strong>
      {after}
      {children}
    </p>
  );
}
