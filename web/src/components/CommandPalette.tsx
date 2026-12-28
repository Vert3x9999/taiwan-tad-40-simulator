import { Command } from 'cmdk';
import { pickText, useT } from '../i18n/dict';
import { useSimStore } from '../store/simStore';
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
  const { t, locale, toggleLocale } = useT();
  const qualityMode = useSimStore((s) => s.qualityMode);
  const cycleQualityMode = useSimStore((s) => s.cycleQualityMode);

  const runAndClose = (fn: () => void) => {
    fn();
    onOpenChange(false);
  };

  return (
    <Command.Dialog
      open={open}
      onOpenChange={onOpenChange}
      label={t('cmdkDialogLabel')}
      className="fixed inset-0 z-[100]"
    >
      <div
        data-lenis-prevent
        className="w-[min(640px,92vw)] mx-auto border border-[var(--border-strong)] bg-[var(--surface)] text-[var(--text)] overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
          <Command.Input
            placeholder={t('cmdkPlaceholder')}
            data-testid="cmdk-input"
            className="w-full bg-transparent text-[13px] font-mono-tech text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
          />
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="ml-3 font-mono-tech text-[10px] text-[var(--text-muted)] hover:text-[var(--text)] shrink-0 cursor-pointer"
          >
            {t('cmdkClose')}
          </button>
        </div>

        <Command.List
          data-lenis-prevent
          className="max-h-[420px] overflow-y-auto tad-scroll py-2"
        >
          <Command.Empty className="py-10 text-center font-mono-tech text-[12px] text-[var(--text-muted)]">
            {t('cmdkEmpty')}
          </Command.Empty>

          <Command.Group heading={t('cmdkGroupScenarios')}>
            {scenarios.map((sc) => {
              const isCurrent = sc.code === activeCode;
              const nameText = pickText(locale, sc.name_en, sc.name, sc.code);
              const catText = pickText(
                locale,
                sc.category_label_en,
                sc.category_label,
                sc.category
              );
              const scopeText = sc.is_official_scope
                ? t('scopeFullCore')
                : t('scopeFullExt');

              const hwSubText =
                sc.highway_subcategory === 'exit_queue_spillback'
                  ? t('hwSubExitQueue')
                  : sc.highway_subcategory === 'crash_lane_closure'
                    ? t('hwSubCrashClosure')
                    : sc.highway_subcategory === 'stop_and_go_wave'
                      ? t('hwSubStopAndGo')
                      : sc.highway_subcategory === 'ramp_metering_merge'
                        ? t('hwSubRampMeter')
                        : '';

              return (
                <Command.Item
                  key={sc.code}
                  value={`${sc.code} ${nameText} ${catText} ${hwSubText} ${sc.template_id} ${scopeText}`}
                  onSelect={() => runAndClose(() => onSelectScenario(sc.code))}
                  className="px-4 py-2.5 flex items-center justify-between gap-3 text-[13px] min-w-0"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <span className="font-mono-tech text-[11px] text-[var(--text-muted)] w-9 shrink-0">
                      {sc.code}
                    </span>
                    <span className="truncate text-[var(--text)] leading-snug">{nameText}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 font-mono-tech text-[10px] text-[var(--text-muted)]">
                    {hwSubText && (
                      <span className="hidden sm:inline px-1.5 py-0.5 border border-[var(--border-strong)] text-[var(--ehmi)] whitespace-nowrap">
                        {hwSubText}
                      </span>
                    )}
                    <span className="hidden md:inline whitespace-nowrap">{catText}</span>
                    {isCurrent && (
                      <span className="text-[var(--ehmi)] whitespace-nowrap">{t('cmdkActiveTag')}</span>
                    )}
                  </div>
                </Command.Item>
              );
            })}
          </Command.Group>

          <Command.Group heading={t('cmdkGroupCommands')}>
            <Command.Item
              data-testid="cmdk-lang-toggle"
              value={
                locale === 'en'
                  ? 'Switch Language English Traditional Chinese locale i18n zh en'
                  : '切換介面語言 繁體中文 英文 language locale zh en'
              }
              onSelect={() => runAndClose(toggleLocale)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleLang')}</span>
              <span className="text-[var(--text-muted)]">{t('cmdkToggleLangHint')}</span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Toggle Dark Light Theme mode appearance'
                  : '切換深色 淺色 主題 外觀 dark light theme'
              }
              onSelect={() => runAndClose(onToggleTheme)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleTheme')}</span>
              <span className="text-[var(--text-muted)]">
                {theme === 'dark' ? t('cmdkThemeDarkToLight') : t('cmdkThemeLightToDark')}
              </span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Switch 2D CAD 2.5D Isometric FSD Chase Camera projection'
                  : '切換 2D 平面 2.5D 等角 FSD 追尾 視角 相機 camera'
              }
              onSelect={() => runAndClose(onToggleCameraMode)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleCamera')}</span>
              <span className="text-[var(--text-muted)]">
                {cameraMode === '2.5d'
                  ? t('cmdkCam25To2')
                  : cameraMode === 'fsd'
                    ? t('cmdkCamFsdTo2')
                    : t('cmdkCam2To25')}
              </span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Toggle OBB Wireframes bounding boxes collision'
                  : '切換 OBB 碰撞邊界框線 wireframe'
              }
              onSelect={() => runAndClose(() => onToggleOverlay('obb'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleObb')}</span>
              <span className="text-[var(--text-muted)]">
                {overlays.obb ? t('dockObbOn') : t('dockObbOff')}
              </span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Toggle Lane Forbidden Zones markings wait edges'
                  : '切換 車道線 禁行區 圖層 lanes'
              }
              onSelect={() => runAndClose(() => onToggleOverlay('lanes'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleLanes')}</span>
              <span className="text-[var(--text-muted)]">
                {overlays.lanes ? t('dockLanesOn') : t('dockLanesOff')}
              </span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Toggle Occlusion Fan blind spot sensor'
                  : '切換 視線遮蔽扇形 盲區 occlusion'
              }
              onSelect={() => runAndClose(() => onToggleOverlay('occlusion'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleOcclusion')}</span>
              <span className="text-[var(--text-muted)]">
                {overlays.occlusion ? t('dockOcclusionOn') : t('dockOcclusionOff')}
              </span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Toggle Metric Dimensions meter CAD labels'
                  : '切換 公尺標尺 標註 meters'
              }
              onSelect={() => runAndClose(() => onToggleOverlay('meters'))}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleMeters')}</span>
              <span className="text-[var(--text-muted)]">
                {overlays.meters ? t('dockMetersOn') : t('dockMetersOff')}
              </span>
            </Command.Item>

            <Command.Item
              data-testid="cmdk-quality-toggle"
              value={
                locale === 'en'
                  ? 'Cycle Render Quality Auto High Eco performance fps'
                  : '切換 渲染畫質 自動 高 輕量 效能 quality auto high eco'
              }
              onSelect={() => runAndClose(cycleQualityMode)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkToggleQuality')}</span>
              <span className="text-[var(--text-muted)]">
                {qualityMode === 'auto'
                  ? t('dockQualityAuto')
                  : qualityMode === 'high'
                    ? t('dockQualityHigh')
                    : t('dockQualityEco')}
              </span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Jump to Scenario Index 40 list'
                  : '跳轉 情境索引 40 index'
              }
              onSelect={() => runAndClose(onJumpIndex)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkJumpIndex')}</span>
              <span className="text-[var(--text-muted)]">↗</span>
            </Command.Item>

            <Command.Item
              value={
                locale === 'en'
                  ? 'Jump to Open Data sample results csv reconciliation'
                  : '跳轉 公開數據 實車比對 Open Data CSV'
              }
              onSelect={() => runAndClose(onJumpOpenData)}
              className="px-4 py-2.5 flex items-center justify-between text-[12px] font-mono-tech"
            >
              <span>{t('cmdkJumpOpenData')}</span>
              <span className="text-[var(--text-muted)]">↗</span>
            </Command.Item>
          </Command.Group>
        </Command.List>

        <div className="px-4 py-2.5 border-t border-[var(--border)] flex items-center justify-between font-mono-tech text-[10px] text-[var(--text-muted)]">
          <span>{t('cmdkFooterNav')}</span>
          <span>TAD // TW-40</span>
        </div>
      </div>
    </Command.Dialog>
  );
}
