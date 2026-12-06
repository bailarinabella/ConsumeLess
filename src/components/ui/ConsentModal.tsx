import { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { ModalShell } from './ModalShell';

interface ConsentModalProps {
  initialIncludeProfile: boolean;
  actionDescription: string;
  onAccept: (includeProfileInAI: boolean) => void;
  onCancel: () => void;
}

export function ConsentModal({
  initialIncludeProfile,
  actionDescription,
  onAccept,
  onCancel,
}: ConsentModalProps) {
  const [includeProfile, setIncludeProfile] = useState(initialIncludeProfile);

  return (
    <ModalShell title="Privacidad y uso de Inteligencia Artificial" onClose={onCancel}>
      <div className="space-y-3 text-[13.5px] leading-relaxed text-[var(--cl-ink)]">
        <div className="flex items-start gap-3 rounded-[14px] bg-[var(--cl-soft)] p-3.5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[var(--cl-pur-ink)]" />
          <p>
            Antes de continuar con <strong>{actionDescription}</strong>, confirma si deseas procesar
            esta información mediante el modelo multimodal <strong>Gemini</strong> a través de
            nuestro servidor seguro.
          </p>
        </div>

        <div className="space-y-2 rounded-[16px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-3.5 text-[12.5px] text-[var(--cl-mute)]">
          <p className="font-semibold text-[var(--cl-ink)]">¿Qué información se procesa externamente?</p>
          <ul className="list-disc space-y-1 pl-4">
            <li>
              <strong>Fotografías optimizadas:</strong> se redimensionan en tu dispositivo y se
              eliminan metadatos EXIF/GPS antes de enviarse.
            </li>
            <li>
              <strong>Atributos de prendas y criterios:</strong> categorías, colores, ocasión, clima y
              respuestas de reflexión que decidas consultar.
            </li>
            <li>
              <strong>Sin fines comerciales:</strong> no hay cuentas externas, anuncios ni enlaces de
              compra. Puedes revocar este permiso o usar funciones manuales en cualquier momento desde{' '}
              <em>Perfil</em>.
            </li>
          </ul>
        </div>

        <label className="flex cursor-pointer items-start gap-2.5 rounded-[14px] border border-[var(--cl-line)] bg-[var(--cl-card)] p-3">
          <input
            type="checkbox"
            checked={includeProfile}
            onChange={(e) => setIncludeProfile(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-[var(--cl-pur)]"
          />
          <span className="text-[12.5px]">
            Incluir opcionalmente mis preferencias de ajuste, colores y notas personales para adaptar
            las recomendaciones de outfits y reflexión.
          </span>
        </label>

        <div className="grid grid-cols-1 gap-2 pt-2 sm:grid-cols-2">
          <button
            type="button"
            onClick={onCancel}
            className="cl-btn-sec min-h-[44px] rounded-[14px] px-4 py-2.5 text-[13px] font-bold"
          >
            Continuar sin IA (manual)
          </button>
          <button
            type="button"
            onClick={() => onAccept(includeProfile)}
            className="cl-grad min-h-[44px] rounded-[14px] px-4 py-2.5 text-[13px] font-bold text-white transition-opacity hover:opacity-95"
          >
            Autorizar y continuar
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
