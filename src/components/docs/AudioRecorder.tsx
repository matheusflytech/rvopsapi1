import { useState, useRef, useCallback } from "react";
import { Mic, MicOff, Upload, Loader2, CheckCircle2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { DocFile } from "@/lib/docs/types";
import { mapResponseToDocFile } from "@/lib/docs/import-doc";

// Mesmo endpoint do fluxo de importação de texto — o n8n decide o caminho pelo tipo do body
const N8N_ENDPOINT = "https://integrations-hook.beeno.ai/webhook/agenteiarvopsdocapi";

type Status = "idle" | "recording" | "recorded" | "processing" | "done" | "error";

interface Props {
  existingDoc: DocFile;
  onDocReady: (doc: DocFile) => void;
  onClose: () => void;
}

export function AudioRecorder({ existingDoc, onDocReady, onClose }: Props) {
  const [nomeDoc, setNomeDoc] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [recordingTime, setRecordingTime] = useState(0);
  const [audioBlob, setAudioBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const startRecording = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream, { mimeType: "audio/webm" });
      chunksRef.current = [];

      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        setAudioBlob(blob);
        setAudioUrl(URL.createObjectURL(blob));
        setStatus("recorded");
        stream.getTracks().forEach((t) => t.stop());
      };

      recorder.start(500);
      mediaRecorderRef.current = recorder;
      setStatus("recording");
      setRecordingTime(0);
      timerRef.current = setInterval(() => setRecordingTime((t) => t + 1), 1000);
    } catch {
      setErrorMsg("Não foi possível acessar o microfone.");
      setStatus("error");
    }
  }, []);

  const stopRecording = useCallback(() => {
    mediaRecorderRef.current?.stop();
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioBlob(file);
    setAudioUrl(URL.createObjectURL(file));
    setStatus("recorded");
  }, []);

  const process = useCallback(async () => {
    if (!audioBlob) return;
    setStatus("processing");
    setErrorMsg("");

    try {
      const arrayBuffer = await audioBlob.arrayBuffer();
      const base64 = btoa(
        new Uint8Array(arrayBuffer).reduce((d, b) => d + String.fromCharCode(b), "")
      );

      const response = await fetch(N8N_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          audio_base64: base64,
          audio_mime: audioBlob.type || "audio/webm",
          nome_documento: nomeDoc.trim() || "Documento por áudio",
        }),
      });

      if (!response.ok) throw new Error(`Erro ${response.status} no servidor.`);

      const data = await response.json();
      if (data.error) throw new Error(data.message || "Erro ao processar.");

      const doc = mapResponseToDocFile(data, {
        ...existingDoc,
        name: nomeDoc.trim() || "Documento por áudio",
      });

      setStatus("done");
      setTimeout(() => { onDocReady(doc); onClose(); }, 1000);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Erro desconhecido.");
      setStatus("error");
    }
  }, [audioBlob, nomeDoc, existingDoc, onDocReady, onClose]);

  const reset = () => {
    setStatus("idle");
    setAudioBlob(null);
    setAudioUrl(null);
    setErrorMsg("");
    setRecordingTime(0);
  };

  const fmt = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

  return (
    <div className="flex flex-col gap-5 pt-2">
      <div className="flex flex-col gap-1.5">
        <label className="text-xs font-mono tracking-widest text-muted-foreground">
          NOME DO DOCUMENTO
        </label>
        <Input
          placeholder="Ex: Assessment Pilbox, Regra de negócio..."
          value={nomeDoc}
          onChange={(e) => setNomeDoc(e.target.value)}
          disabled={status === "processing" || status === "done"}
          className="bg-surface-2 border-border"
        />
      </div>

      <div className="flex flex-col gap-2">
        <label className="text-xs font-mono tracking-widest text-muted-foreground">ÁUDIO</label>

        {status === "idle" && (
          <>
            <Button
              onClick={startRecording}
              className="w-full gap-2 bg-primary hover:bg-primary/90"
            >
              <Mic className="size-4" /> Gravar áudio
            </Button>
            <div className="flex items-center gap-3">
              <div className="flex-1 h-px bg-border" />
              <span className="text-xs text-muted-foreground">ou</span>
              <div className="flex-1 h-px bg-border" />
            </div>
            <Button
              variant="outline"
              onClick={() => fileInputRef.current?.click()}
              className="w-full gap-2"
            >
              <Upload className="size-4" /> Enviar arquivo de áudio
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={handleFileUpload}
            />
          </>
        )}

        {status === "recording" && (
          <div className="flex flex-col items-center gap-3 py-6 border border-border rounded-xl bg-surface-2">
            <div className="size-3 rounded-full bg-red-500 animate-pulse" />
            <span className="font-mono text-2xl tabular-nums">{fmt(recordingTime)}</span>
            <p className="text-xs text-muted-foreground text-center px-4">
              Fale o conteúdo do documento — o n8n vai transcrever e estruturar automaticamente.
            </p>
            <Button onClick={stopRecording} variant="outline" className="gap-2">
              <MicOff className="size-4" /> Parar
            </Button>
          </div>
        )}

        {status === "recorded" && audioUrl && (
          <div className="flex flex-col gap-3 p-4 border border-border rounded-xl bg-surface-2">
            <audio controls src={audioUrl} className="w-full" />
            <div className="flex gap-2">
              <Button variant="outline" onClick={reset} className="flex-1 text-xs">
                Regravar
              </Button>
              <Button
                onClick={process}
                className="flex-1 gap-2 bg-primary hover:bg-primary/90 text-xs"
              >
                Processar com IA
              </Button>
            </div>
          </div>
        )}

        {status === "processing" && (
          <div className="flex flex-col items-center gap-3 py-8">
            <Loader2 className="size-8 animate-spin text-primary" />
            <p className="text-sm text-muted-foreground text-center">
              Transcrevendo e estruturando...
            </p>
            <p className="text-xs text-muted-foreground/60 text-center">Pode levar até 1 minuto</p>
          </div>
        )}

        {status === "done" && (
          <div className="flex flex-col items-center gap-3 py-8">
            <CheckCircle2 className="size-8 text-green-500" />
            <p className="text-sm text-center">Documento criado. Abrindo...</p>
          </div>
        )}

        {status === "error" && (
          <div className="flex flex-col gap-3">
            <div className="flex items-start gap-2 p-3 rounded-lg bg-destructive/10 border border-destructive/20">
              <AlertCircle className="size-4 text-destructive shrink-0 mt-0.5" />
              <p className="text-xs text-destructive">{errorMsg}</p>
            </div>
            <Button variant="outline" onClick={reset} className="w-full">
              Tentar novamente
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
