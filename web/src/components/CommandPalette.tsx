import { Command } from 'cmdk';
import type { CameraMode, OverlayFlags, ScenarioMeta, ThemeMode } from '../types/tad';

interface CommandPaletteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  scenarios: ScenarioMeta[];
  activeCode: string;
  theme: ThemeMode;
  cameraMode: CameraMode;
  overlays: OverlayFlags;
  onSelectScenario: (code: string) => void;
  onToggleTheme: () => void;
  onToggleCameraMode: () => void;
  onToggleOverlay: (key: keyof OverlayFlags) => void;
  onJumpIndex: () => void;
  onJumpOpenData: () => void;
}

export function CommandPalette({
  open,
  onOpenChange,
  scenarios,
  activeCode,
  theme,
  cameraMode,
  overlays,
  onSelectScenario,
  onToggleTheme,
  onToggleCameraMode,
  onToggleOverlay,
  onJumpIndex,
  onJumpOpenData,
}: CommandPaletteProps) {
  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label="TAD 40-Scenario Command Palette"
      className="fixed inset-0 z-[100]"
    >
      <div
        data-lenis-prevent
        className="w-[min(640px,92vw)] mx-auto border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
          <Command.Input
            placeholder="Search 40 scenarios (S01–S40) or workbench commands..."
            data-testid="cmdk-input"
            className="w-full bg-transparent text-[13px] font-mono-tech text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="ml-3 font-mono-tech text-[10px] text-[var(--text-muted)] hover:text-[var(--text)] shrink-0 cursor-pointer"
          >
            [ esc ]
          </button>
        </div>

        <Command.List
          data-lenis-prevent
          className="max-h-[420px] overflow-y-auto tad-scroll py-2"
        >
          <Command.Empty className="py-10 text-center font-mono-tech text-[12px] text-[var(--text-muted)]">
            No matching scenario or command.
          </Command.Empty>

          <Command.Group heading="SCENARIOS // S01 – S40">
            {scenarios.map((sc) => {
              const isCurrent = sc.code === activeCode;
              return (
                <Command.Item
                  key={sc.code}
                  value={`${sc.code} ${sc.name} ${sc.category_label} ${sc.template_id} ${sc.scope_tag}`}
                  onSelect={() => runAndClose(() => onSelectScenario(sc.code))}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-[13px]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-tech text-[11px] text-[var(--text-muted)] w-9 shrink-0">
                      {sc.code}
                    </span>
                    <span className="truncate text-[var(--text)]">{sc.name}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono-tech text-[10px] text-[var(--text-muted)]">
                    <span className="hidden sm:inline">{sc.category_label}</span>
                    {isCurrent && (
                      <span className="text-[var(--ehmi)]">[ active ]</span>
                    )}
                  </div>
                </Command.Item>
              );
            })}
          </Command.Group>

          <Command.Group heading="WORKBENCH COMMANDS">
            <Command.Item
              value="Toggle Dark Light Theme mode appearance"
              onSelect={() => runAndClose(onToggleTheme)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Toggle Dark / Light Theme</span>
              <span className="text-[var(--text-muted)]">
                [ {theme === 'dark' ? 'dark → light' : 'light → dark'} ]
              </span>
            </Command.Item>

            <Command.Item
              value="Switch 2D CAD 2.5D Isometric Camera projection"
              onSelect={() => runAndClose(onToggleCameraMode)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Switch 2D CAD / 2.5D Isometric</span>
              <span className="text-[var(--text-muted)]">
                [ {cameraMode === '2.5d' ? '2.5d → 2d' : '2d → 2.5d'} ]
              </span>
            </Command.Item>

            <Command.Item
              value="Toggle OBB Wireframes bounding boxes collision"
              onSelect={() => runAndClose(() => onToggleOverlay('obb'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Toggle OBB Wireframes</span>
              <span className="text-[var(--text-muted)]">
                [ obb: {overlays.obb ? 'on' : 'off'} ]
              </span>
            </Command.Item>

            <Command.Item
              value="Toggle Lane Forbidden Zones markings wait edges"
              onSelect={() => runAndClose(() => onToggleOverlay('lanes'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Toggle Lane &amp; Forbidden Zones</span>
              <span className="text-[var(--text-muted)]">
                [ lanes: {overlays.lanes ? 'on' : 'off'} ]
              </span>
            </Command.Item>

            <Command.Item
              value="Toggle Occlusion Fan blind spot sensor"
              onSelect={() => runAndClose(() => onToggleOverlay('occlusion'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Toggle Occlusion Fan</span>
              <span className="text-[var(--text-muted)]">
                [ occlusion: {overlays.occlusion ? 'on' : 'off'} ]
              </span>
            </Command.Item>

            <Command.Item
              value="Toggle Metric Dimensions meter CAD labels"
              onSelect={() => runAndClose(() => onToggleOverlay('meters'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Toggle Metric Dimensions</span>
              <span className="text-[var(--text-muted)]">
                [ meters: {overlays.meters ? 'on' : 'off'} ]
              </span>
            </Command.Item>

            <Command.Item
              value="Jump to Scenario Index 40 list"
              onSelect={() => runAndClose(onJumpIndex)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Jump to Scenario Index (40)</span>
              <span className="text-[var(--text-muted)]">↗</span>
            </Command.Item>

            <Command.Item
              value="Jump to Open Data sample results csv reconciliation"
              onSelect={() => runAndClose(onJumpOpenData)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>Jump to Open Data &amp; Sim-to-Real</span>
              <span className="text-[var(--text-muted)]">↗</span>
            </Command.Item>
          </Command.Group>
        </Command.List>

        <div className="px-4 py-2.5 border-t border-[var(--border)] flex items-center justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
          <span>↑↓ navigate · ↵ select · esc close</span>
          <span>TAD // TW-40</span>
        </div>
      </div>
    </Command.Dialog>
  );
}
