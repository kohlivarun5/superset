"use client";

import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";

interface LocalTerminalProps {
	sessionId: string;
	wsUrl: string;
}

export function LocalTerminal({ sessionId, wsUrl }: LocalTerminalProps) {
	const containerRef = useRef<HTMLDivElement | null>(null);
	const [state, setState] = useState<"connecting" | "open" | "closed">(
		"connecting",
	);

	useEffect(() => {
		const container = containerRef.current;
		if (!container) return;

		const terminal = new Terminal({
			cursorBlink: true,
			cursorStyle: "block",
			fontFamily:
				'"JetBrains Mono", "MesloLGS NF", "Menlo", "Monaco", monospace',
			fontSize: 13,
			scrollback: 5000,
			theme: {
				background: "#151110",
				foreground: "#eae8e6",
				cursor: "#e07850",
				selectionBackground: "rgba(224, 120, 80, 0.25)",
			},
		});
		const fit = new FitAddon();
		terminal.loadAddon(fit);
		terminal.open(container);

		const fitAndResize = () => {
			try {
				fit.fit();
				if (socket.readyState === WebSocket.OPEN) {
					socket.send(
						JSON.stringify({
							type: "resize",
							cols: terminal.cols,
							rows: terminal.rows,
						}),
					);
				}
			} catch {
				// best-effort while layout settles
			}
		};

		const socket = new WebSocket(wsUrl);
		socket.onopen = () => {
			setState("open");
			fitAndResize();
		};
		socket.onmessage = (event) => {
			const message = JSON.parse(String(event.data)) as
				| { type: "hello" | "snapshot" | "data"; data?: string }
				| { type: "exit"; code: number | null; signal: number | null }
				| { type: "error"; message: string }
				| { type: "pong" };
			if (message.type === "snapshot" || message.type === "data") {
				terminal.write(message.data ?? "");
			} else if (message.type === "exit") {
				terminal.write(
					`\r\n\x1b[33m[terminal exited code=${message.code ?? ""} signal=${message.signal ?? ""}]\x1b[0m\r\n`,
				);
				setState("closed");
			} else if (message.type === "error") {
				terminal.write(`\r\n\x1b[31m${message.message}\x1b[0m\r\n`);
			}
		};
		socket.onclose = () => setState("closed");
		socket.onerror = () => setState("closed");

		const dataDisposable = terminal.onData((data) => {
			if (socket.readyState !== WebSocket.OPEN) return;
			socket.send(JSON.stringify({ type: "input", data }));
		});
		const resizeObserver = new ResizeObserver(fitAndResize);
		resizeObserver.observe(container);

		return () => {
			resizeObserver.disconnect();
			dataDisposable.dispose();
			socket.close();
			terminal.dispose();
		};
	}, [wsUrl]);

	return (
		<section className="flex min-h-0 flex-1 flex-col overflow-hidden border border-neutral-800 bg-[#151110]">
			<div className="flex items-center justify-between border-neutral-800 border-b px-3 py-2 text-neutral-300 text-xs">
				<span className="font-medium">Terminal {sessionId.slice(0, 8)}</span>
				<span>{state}</span>
			</div>
			<div
				ref={containerRef}
				className="min-h-[420px] flex-1 overflow-hidden"
			/>
		</section>
	);
}
