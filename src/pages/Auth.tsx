import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Alert, Button, Card, Field } from "@/components/ui";

export default function AuthPage() {
  const [mode, setMode] = useState<"entrar" | "criar">("entrar");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [msg, setMsg] = useState<{ tone: "red" | "green"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const nav = useNavigate();
  const [sp] = useSearchParams();
  const back = sp.get("voltar") || "/";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    if (mode === "entrar") {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setMsg({ tone: "red", text: "E-mail ou senha incorretos." });
      else nav(back);
    } else {
      const { error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: `${window.location.origin}${back}` } });
      if (error) setMsg({ tone: "red", text: error.message });
      else setMsg({ tone: "green", text: "Conta criada. Confirme pelo link enviado ao seu e-mail, se solicitado, e entre." });
    }
    setBusy(false);
  };

  const google = () => supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${window.location.origin}${back}` } });

  return (
    <div className="container-page max-w-md">
      <Card>
        <h1 className="mb-4 text-xl font-semibold">{mode === "entrar" ? "Entrar" : "Criar conta"}</h1>
        <form onSubmit={submit} className="space-y-3">
          {mode === "criar" && <Field label="Nome completo"><input className="input" required value={name} onChange={(e) => setName(e.target.value)} /></Field>}
          <Field label="E-mail"><input className="input" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
          <Field label="Senha"><input className="input" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          <Button type="submit" loading={busy} className="w-full">{mode === "entrar" ? "Entrar" : "Criar conta"}</Button>
        </form>
        <Button variant="secondary" className="mt-3 w-full" onClick={google}>Continuar com Google</Button>
        <button className="mt-4 w-full text-center text-sm text-brand-700" onClick={() => setMode(mode === "entrar" ? "criar" : "entrar")}>
          {mode === "entrar" ? "Não tem conta? Criar agora" : "Já tem conta? Entrar"}
        </button>
      </Card>
    </div>
  );
}
