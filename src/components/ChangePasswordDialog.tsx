import { useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { ApiError } from '../api/http';
import { changePassword } from '../api/session';

const MIN = 10;

export function ChangePasswordDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const [atual, setAtual] = useState('');
  const [nova, setNova] = useState('');
  const [repetir, setRepetir] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [pronto, setPronto] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErro(null);
    if (nova.length < MIN) return setErro(`A nova senha precisa ter pelo menos ${MIN} caracteres.`);
    if (nova !== repetir) return setErro('A confirmação está diferente da nova senha.');
    if (nova === atual) return setErro('A nova senha precisa ser diferente da atual.');
    setSalvando(true);
    try {
      await changePassword(atual, nova);
      setPronto(true);
    } catch (err) {
      setErro(err instanceof ApiError ? err.message : 'Sem conexão com o servidor. Tente de novo.');
    } finally {
      setSalvando(false);
    }
  };

  // Portal: o cabeçalho tem backdrop-blur, que prenderia o modal (position: fixed) dentro dele
  return createPortal(
    <div className="modal-fundo">
      <form onSubmit={submit} role="dialog" aria-label="Trocar senha" className="modal max-w-[440px]">
        <header className="flex items-start justify-between gap-4 px-6 pt-6">
          <div>
            <p className="rotulo">Sua conta</p>
            <h2 className="titulo mt-1 text-[28px]">Trocar senha</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Fechar" className="btn-icone -mr-2 -mt-2">
            <X size={20} />
          </button>
        </header>

        {pronto ? (
          <div className="space-y-2 px-6 py-5">
            <p className="flex items-center gap-2 text-[16px] font-semibold">
              <Check size={18} strokeWidth={2.5} /> Senha trocada
            </p>
            <p className="text-[14px] text-grafite">Use a nova senha no próximo login. Se a conta estava aberta em outro aparelho, ela saiu de lá.</p>
          </div>
        ) : (
          <div className="space-y-4 px-6 py-5">
            {/* ajuda o gerenciador de senhas a saber de qual conta é a senha */}
            <input type="email" autoComplete="username" value={email} readOnly hidden />
            <label className="block">
              <span className="rotulo-campo">Senha atual</span>
              <input type="password" autoComplete="current-password" value={atual} onChange={(e) => setAtual(e.target.value)} required className="campo" />
            </label>
            <label className="block">
              <span className="rotulo-campo">Nova senha (mín. {MIN} caracteres)</span>
              <input type="password" autoComplete="new-password" value={nova} onChange={(e) => setNova(e.target.value)} required minLength={MIN} className="campo" />
            </label>
            <label className="block">
              <span className="rotulo-campo">Repita a nova senha</span>
              <input type="password" autoComplete="new-password" value={repetir} onChange={(e) => setRepetir(e.target.value)} required className="campo" />
            </label>
            {erro && (
              <p role="alert" className="aviso">
                {erro}
              </p>
            )}
          </div>
        )}

        <footer className="flex justify-end gap-2 border-t border-linha px-6 py-4">
          {pronto ? (
            <button type="button" onClick={onClose} className="btn btn-asfalto">
              Fechar
            </button>
          ) : (
            <>
              <button type="button" onClick={onClose} className="btn btn-contorno">
                Cancelar
              </button>
              <button type="submit" disabled={salvando} className="btn btn-asfalto">
                {salvando ? 'Salvando…' : 'Trocar senha'}
              </button>
            </>
          )}
        </footer>
      </form>
    </div>,
    document.body,
  );
}
