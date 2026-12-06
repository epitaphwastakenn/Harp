import {
  lazy,
  memo,
  Suspense,
  useRef,
  useState,
  type ReactNode,
  type KeyboardEvent,
  type PointerEvent,
} from "react";
import { flushSync } from "react-dom";
import { useGT } from "gt-react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ImageIcon,
  MessageSquarePlusIcon,
  PencilIcon,
  TextIcon,
  XIcon,
} from "lucide-react";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import type { ExpandedImageItem, ExpandedImagePreview } from "./ExpandedImagePreview";
import { resolveExternalWebLinkHost } from "./externalLinkContextMenu";
import { useAssetUrlRefresh, useAssetUrls, useAssetUrlState } from "../../assets/assetUrls";
import { ExpandedModelControls } from "./ExpandedModelControls";
import { previewModelSource } from "./modelViewer/modelPreviewFetch";
import { ExpandedImageFilmstrip, expandedImageFilmstripHeightPx } from "./ExpandedImageFilmstrip";
import { OpenMediaLink } from "../media/OpenMediaLink";
import { MediaActions, type MediaActionSource, useMediaActions } from "../media/MediaActions";
import type { AttachPreviewFile } from "../media/mediaContent";
import { MediaVideoPlayer } from "../media/MediaVideoPlayer";
import { isContextMenuOpen } from "../../contextMenuFallback";
import {
  SnapShotAccessibilityData,
  SnapShotCopyButton,
  SnapShotContentsButton,
  snapShotAccessibilityDetails,
} from "./SnapShotAttachmentDetails";
import { ZoomableImage, type ZoomableImageHandle } from "./ZoomableImage";
import { cn } from "~/lib/utils";
import {
  type EditedImage,
  ImageAnnotationOverlay,
  type ImageAnnotationStatus,
} from "./ImageAnnotationOverlay";
import { composerFloatingLayerProps } from "./composerEventScope";
import { useAtomValue } from "@effect/atom-react";
import type { AssetResource, EnvironmentId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { expandedImageKey } from "./ExpandedImagePreview";
import { registerThreadOverlay } from "./threadOverlayRetention";
import { mediaReferenceFileName } from "@t3tools/client-runtime/media-reference";
import { mediaMimeType, mediaMimeTypeFromExtension } from "@t3tools/shared/mediaPreview";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

const ModelViewer = lazy(() => import("./modelViewer/ModelViewer"));

interface ModelViewState {
  readonly still?: boolean | undefined;
  readonly version?: number;
  readonly reason?: string | undefined;
}

interface ExpandedImageDialogProps {
  preview: ExpandedImagePreview;
  onClose: () => void;
  onAttachFile?: AttachPreviewFile | undefined;
}

function AttachPreviewFileButton(props: {
  readonly source: MediaActionSource;
  readonly disabled: boolean;
  readonly onAttach: AttachPreviewFile;
}) {
  const gt = useGT();
  const { readAttachmentFile, canReadMedia } = useMediaActions(props.source);
  const [attaching, setAttaching] = useState(false);
  const disabled = props.disabled || !canReadMedia || attaching;
  const label = gt`Add to chat`;
  return (
    <SharedTooltipTrigger
      render={
        <Button
          type="button"
          aria-label={label}
          aria-disabled={disabled}
          onClick={() => {
            if (disabled) return;
            setAttaching(true);
            void props.onAttach(readAttachmentFile).finally(() => setAttaching(false));
          }}
          size="icon-micro"
          variant="overlay"
        />
      }
      label={label}
    >
      <MessageSquarePlusIcon className="size-3" aria-hidden="true" />
    </SharedTooltipTrigger>
  );
}

const EXPANDED_MEDIA_STATE_CLASS_NAME =
  "flex aspect-auto h-48 min-h-0 w-[min(var(--media-width),32rem)] flex-col items-center justify-center gap-3 rounded-lg border border-border/70 bg-black p-6 text-center text-sm text-white shadow-2xl";

function ExpandedMediaFailure({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className={EXPANDED_MEDIA_STATE_CLASS_NAME}>
      {children}
    </div>
  );
}

const swipeDistancePx = 48;

function NeighbourImagePrefetch({
  environmentId,
  resources,
}: {
  readonly environmentId: EnvironmentId;
  readonly resources: ReadonlyArray<AssetResource>;
}) {
  const urls = useAssetUrls(environmentId, resources);
  return resources.map((resource, position) => {
    const url = urls[position];
    return url === null || url === undefined ? null : (
      <img
        key={JSON.stringify(resource)}
        src={url}
        alt=""
        aria-hidden
        decoding="async"
        className="hidden"
      />
    );
  });
}

function itemMimeType(item: ExpandedImageItem): string | undefined {
  if (item.mimeType) return item.mimeType;
  const reference = item.actionsSource?.reference;
  const fileName = reference && mediaReferenceFileName(reference);
  if (fileName) {
    return mediaMimeTypeFromExtension(fileName.slice(fileName.lastIndexOf("."))) ?? undefined;
  }
  return mediaMimeType(item.src ?? "") ?? undefined;
}

function ExpandedVideo({ item }: { readonly item: ExpandedImageItem }) {
  const asset = item.actionsSource?.asset;
  const assetUrl = useAssetUrlState(asset?.environmentId ?? null, asset?.resource ?? null);
  const refreshAssetUrl = useAssetUrlRefresh(asset?.environmentId ?? null, asset?.resource ?? null);
  const src = asset
    ? assetUrl._tag === "Success"
      ? assetUrl.url + (item.srcFragment ?? "")
      : null
    : item.src;
  return (
    <MediaVideoPlayer
      src={src}
      label={item.name}
      sourceFailed={assetUrl._tag === "Failure"}
      originalUrl={item.originalUrl}
      preload="metadata"
      autoPlay={item.autoPlay ?? true}
      className="block max-h-[var(--media-height)] max-w-[var(--media-width)] text-center"
      videoClassName="aspect-auto max-h-[var(--media-height)] w-auto max-w-[var(--media-width)] rounded-lg border border-border/70 shadow-2xl"
      stateClassName={EXPANDED_MEDIA_STATE_CLASS_NAME}
      onRetry={asset ? refreshAssetUrl : undefined}
    />
  );
}

export const ExpandedImageDialog = memo(function ExpandedImageDialog({
  preview,
  onClose,
  onAttachFile,
}: ExpandedImageDialogProps) {
  const gt = useGT();
  const [imageOffset, setImageOffset] = useState(0);
  const [failedImageSrc, setFailedImageSrc] = useState<string | null>(null);
  const [accessibilityDetailsSrc, setAccessibilityDetailsSrc] = useState<string | null>(null);
  const [modelViews, setModelViews] = useState<Readonly<Record<number, ModelViewState>>>({});
  const zoomableImageRef = useRef<ZoomableImageHandle>(null);
  const swipeStartRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  // Drawing happens in place over the current image, so the preview around it never moves.
  const [editing, setEditing] = useState(false);
  const [editStatus, setEditStatus] = useState<ImageAnnotationStatus>({
    dirty: false,
    saving: false,
  });
  // A saved edit replaces the draft's bytes; show them here without reopening the preview.
  const [editedImages, setEditedImages] = useState<Readonly<Record<number, EditedImage>>>({});
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const [returnFocus] = useState(() => {
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return { target, focusVisible: target?.matches(":focus-visible") ?? false };
  });
  // The host unmounts the dialog outright, so Base UI never runs finalFocus. Without
  // this, focus stays on the removed dialog, and the composer that owned the opener
  // reads that as a blur and rests. Preserve mouse focus when Escape closes it.
  const close = () => {
    flushSync(onClose);
    const { target, focusVisible } = returnFocus;
    if (target?.isConnected) target.focus({ preventScroll: true, focusVisible });
  };
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // Only a press that starts and ends on the empty area closes; a drag across it does not.
  const emptyAreaPressRef = useRef(false);
  const imageCount = preview.images.length;
  const index =
    imageCount > 0 ? (((preview.index + imageOffset) % imageCount) + imageCount) % imageCount : 0;
  const previewItem = preview.images[index];
  const editedImage = editedImages[index];
  const baseItem =
    previewItem && editedImage
      ? {
          ...previewItem,
          src: editedImage.src,
          name: editedImage.file.name,
          mimeType: editedImage.file.type,
          ...(previewItem.edit
            ? {
                edit: {
                  ...previewItem.edit,
                  file: editedImage.file,
                  name: editedImage.file.name,
                  mimeType: editedImage.file.type,
                },
              }
            : {}),
        }
      : previewItem;
  const modelView = modelViews[index];
  const modelVersions = baseItem?.model?.versions;
  const versionIndex =
    modelVersions === undefined
      ? 0
      : Math.min(modelView?.version ?? modelVersions.length - 1, modelVersions.length - 1);
  const modelVersion = modelVersions?.[versionIndex];
  const versionResource = modelVersion?.resource;
  const item =
    baseItem?.model !== undefined && versionResource !== undefined && baseItem.actionsSource
      ? {
          ...baseItem,
          actionsSource: {
            ...baseItem.actionsSource,
            asset: { environmentId: baseItem.model.environmentId, resource: versionResource },
          },
        }
      : baseItem;
  const updateModelView = (patch: ModelViewState) =>
    setModelViews((current) => ({ ...current, [index]: { ...current[index], ...patch } }));
  const source: MediaActionSource = item?.actionsSource ?? {
    kind: item?.type === "video" ? "video" : "image",
    name: item?.name ?? gt`Media`,
    src: item?.src ?? null,
  };
  const openFile = source.onOpenFile;
  const actionsSource: MediaActionSource = openFile
    ? {
        ...source,
        onOpenFile: () => {
          openFile();
          close();
        },
      }
    : source;

  const assetSource =
    item !== undefined && item.src === null && item.type !== "video"
      ? item.actionsSource?.asset
      : undefined;
  const assetUrl = useAssetUrlState(
    assetSource?.environmentId ?? null,
    assetSource?.resource ?? null,
  );
  const imageSrc = item?.src ?? (assetUrl._tag === "Success" ? assetUrl.url : null);
  const imageLoading = assetSource !== undefined && assetUrl._tag === "Loading";
  const neighbourAssets = [
    ...new Set([(index + imageCount - 1) % imageCount, (index + 1) % imageCount]),
  ].flatMap((neighbour) => {
    const neighbourItem = preview.images[neighbour];
    const asset = neighbourItem?.actionsSource?.asset;
    return neighbour === index ||
      neighbourItem === undefined ||
      neighbourItem.src !== null ||
      neighbourItem.type === "video" ||
      asset === undefined
      ? []
      : [asset];
  });

  const exitEdit = () => {
    // Commit saving: false before focusing so the draw button is enabled in the DOM.
    flushSync(() => {
      setEditing(false);
      setEditStatus({ dirty: false, saving: false });
    });
    editButtonRef.current?.focus({ preventScroll: true });
  };
  const cancelEdit = () => {
    if (!editStatus.saving) exitEdit();
  };

  const navigateImage = (direction: -1 | 1) => {
    if (editing) {
      if (editStatus.dirty) return;
      exitEdit();
    }
    setImageOffset((current) => current + direction);
  };

  const goToImage = (target: number) => {
    setImageOffset(target - preview.index);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.defaultPrevented ||
      isContextMenuOpen() ||
      event.target instanceof HTMLVideoElement ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLSelectElement
    )
      return;
    if (event.target instanceof Element && event.target.closest("[data-model-viewer]") !== null)
      return;
    if (!editing && zoomableImageRef.current?.pan(event.key)) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (preview.images.length <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      event.stopPropagation();
      navigateImage(-1);
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      event.stopPropagation();
      navigateImage(1);
      return;
    }
    if (event.key !== "Home" && event.key !== "End") return;
    event.preventDefault();
    event.stopPropagation();
    goToImage(event.key === "Home" ? 0 : imageCount - 1);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    const inFilmstrip =
      event.target instanceof Element &&
      event.target.closest("[data-expanded-image-filmstrip]") !== null;
    const inModelViewer =
      event.target instanceof Element && event.target.closest("[data-model-viewer]") !== null;
    swipeStartRef.current =
      event.pointerType === "mouse" || imageCount <= 1 || inFilmstrip || inModelViewer
        ? null
        : { pointerId: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (start === null || start.pointerId !== event.pointerId) return;
    if (zoomableImageRef.current?.isZoomed()) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < swipeDistancePx || Math.abs(dx) < Math.abs(dy) * 2) return;
    navigateImage(dx < 0 ? 1 : -1);
  };

  if (!item) return null;
  const showFilmstrip = preview.filmstrip === true && imageCount > 1;
  const stillAvailable = versionResource !== undefined;
  const activeModel =
    item.model !== undefined &&
    modelVersion !== undefined &&
    (modelView?.still !== true || (!stillAvailable && modelView.reason === undefined))
      ? { environmentId: item.model.environmentId, preview: modelVersion.preview }
      : null;
  const showingModel = activeModel !== null;
  const modelFailure =
    item.model !== undefined && !stillAvailable && activeModel === null
      ? (modelView?.reason ?? "The 3D view could not start.")
      : null;
  const isVideo = item.type === "video";
  const editTarget = editing && !isVideo ? item.edit : undefined;
  const openOriginalLink =
    item.originalUrl && resolveExternalWebLinkHost(item.originalUrl) !== null ? (
      <OpenMediaLink originalUrl={item.originalUrl} />
    ) : null;
  const accessibilityDetails = item.source ? snapShotAccessibilityDetails(item.source) : undefined;
  const showingAccessibilityDetails =
    Boolean(accessibilityDetails) && accessibilityDetailsSrc === item.src;
  const contentsLabel = showingAccessibilityDetails
    ? gt`Show screenshot`
    : accessibilityDetails?.format === "json"
      ? gt`Show accessibility JSON`
      : gt`Show extracted text`;

  return (
    <Dialog
      open
      onOpenChange={(open, eventDetails) => {
        if (open) return;
        // Escape belongs to an open context menu first.
        if (eventDetails.reason === "escape-key" && isContextMenuOpen()) {
          eventDetails.cancel();
          return;
        }
        // While drawing, Escape cancels the drawing and nothing else closes the preview.
        if (editing) {
          eventDetails.cancel();
          if (eventDetails.reason === "escape-key") cancelEdit();
          return;
        }
        close();
      }}
    >
      <DialogPopup
        {...composerFloatingLayerProps}
        variant="media"
        mediaControlsPlacement="inside"
        showCloseButton={false}
        bottomStickOnMobile={false}
        className={cn(
          "row-start-1 h-full max-h-[92vh] w-[92vw] max-w-[92vw] touch-pan-y items-center justify-center overflow-visible [--media-width:92vw] sm:[--media-width:calc(92vw-96px)]",
          showFilmstrip
            ? "[--media-height:min(calc((100vh-var(--native-titlebar-height,0px))*0.86),calc(100vh-var(--native-titlebar-height,0px)-224px))]"
            : "[--media-height:min(calc((100vh-var(--native-titlebar-height,0px))*0.86),calc(100vh-var(--native-titlebar-height,0px)-160px))]",
        )}
        onKeyDown={onKeyDown}
        onPointerDown={(event) => {
          emptyAreaPressRef.current = event.target === event.currentTarget;
          onPointerDown(event);
        }}
        onPointerCancel={() => {
          swipeStartRef.current = null;
        }}
        initialFocus={closeButtonRef}
        finalFocus={() => returnFocus.target}
        // A press released on the image still clicks the popup, their common ancestor.
        onPointerUp={(event) => {
          if (event.target !== event.currentTarget) emptyAreaPressRef.current = false;
          onPointerUp(event);
        }}
        onClick={(event) => {
          if (emptyAreaPressRef.current && event.target === event.currentTarget && !editing)
            close();
          emptyAreaPressRef.current = false;
        }}
      >
        <DialogTitle className="sr-only">
          {isVideo ? gt`Expanded video preview` : gt`Expanded image preview`}
        </DialogTitle>
        <Button
          type="button"
          ref={closeButtonRef}
          size="icon"
          variant="media-close"
          className="absolute end-0 top-0 z-20 max-[8rem]:end-auto max-[8rem]:left-1/2 max-[8rem]:-translate-x-1/2"
          onClick={editing ? cancelEdit : close}
          aria-label={
            editing
              ? gt`Cancel drawing`
              : isVideo
                ? gt`Close video preview`
                : gt`Close image preview`
          }
        >
          <XIcon aria-hidden="true" />
        </Button>
        {preview.images.length > 1 && (
          <Button
            type="button"
            size="icon"
            variant="media-navigation"
            className="left-0 top-auto bottom-0 translate-y-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
            aria-label={gt`Previous media`}
            disabled={editing && editStatus.dirty}
            onClick={() => navigateImage(-1)}
          >
            <ChevronLeftIcon className="size-5" />
          </Button>
        )}
        <MediaActions source={actionsSource} showTooltip={false}>
          <div className="relative isolate z-10 flex max-h-full max-w-[var(--media-width)] flex-col items-center">
            {activeModel !== null ? (
              <div className="h-[min(var(--media-height),44rem)] w-[min(var(--media-width),60rem)]">
                <Suspense
                  fallback={
                    <div className={EXPANDED_MEDIA_STATE_CLASS_NAME}>
                      <Spinner size="lg" />
                    </div>
                  }
                >
                  <ModelViewer
                    key={activeModel.preview.previewId}
                    source={previewModelSource(activeModel.environmentId, activeModel.preview)}
                    onUnavailable={(reason) => updateModelView({ still: true, reason })}
                  />
                </Suspense>
              </div>
            ) : modelFailure !== null ? (
              <ExpandedMediaFailure>
                <p>3D view unavailable: {modelFailure}</p>
              </ExpandedMediaFailure>
            ) : item.type === "video" ? (
              <ExpandedVideo key={index} item={item} />
            ) : showingAccessibilityDetails ? (
              accessibilityDetails ? (
                <SnapShotAccessibilityData
                  details={accessibilityDetails}
                  className="h-[min(var(--media-height),40rem)] w-[min(var(--media-width),42rem)] transition-opacity duration-140 ease-out starting:opacity-0 rounded-lg border border-border/70 bg-background p-4 text-xs leading-5 shadow-2xl motion-reduce:transition-none"
                />
              ) : null
            ) : imageLoading ? (
              <div className={EXPANDED_MEDIA_STATE_CLASS_NAME}>
                <Spinner size="lg" />
              </div>
            ) : imageSrc === null || failedImageSrc === imageSrc ? (
              <ExpandedMediaFailure>
                <p>
                  {openOriginalLink
                    ? gt`This image could not be loaded.`
                    : gt`Image unavailable. The file may have been moved or deleted.`}
                </p>
                {openOriginalLink}
              </ExpandedMediaFailure>
            ) : (
              <ZoomableImage
                ref={zoomableImageRef}
                key={`${index}:${imageSrc}`}
                src={imageSrc}
                name={item.name}
                mimeType={itemMimeType(item)}
                reservedHeight={showFilmstrip ? expandedImageFilmstripHeightPx : 0}
                onError={() => setFailedImageSrc(imageSrc)}
                overlay={
                  editTarget ? (
                    <ImageAnnotationOverlay
                      target={editTarget}
                      onStatusChange={setEditStatus}
                      onSaved={(edited) => {
                        setEditedImages((current) => ({ ...current, [index]: edited }));
                        exitEdit();
                      }}
                      onExit={exitEdit}
                    />
                  ) : undefined
                }
              />
            )}
            {item.model !== undefined &&
            modelVersions !== undefined &&
            (stillAvailable || modelVersions.length > 1) ? (
              <ExpandedModelControls
                stillAvailable={stillAvailable}
                showStill={!showingModel}
                versionIndex={versionIndex}
                versionCount={modelVersions.length}
                reason={stillAvailable ? modelView?.reason : undefined}
                onShowStill={(still) => updateModelView({ still, reason: undefined })}
                onVersionChange={(version) =>
                  updateModelView({
                    version,
                    still: modelView?.reason === undefined ? modelView?.still : false,
                    reason: undefined,
                  })
                }
              />
            ) : null}
            <div className="mt-2 flex max-w-[var(--media-width)] items-center justify-center gap-1.5 text-xs text-white/80 max-sm:px-10">
              <span className="truncate" aria-live="polite" aria-atomic="true">
                {item.name}
                {preview.images.length > 1 ? ` (${index + 1}/${preview.images.length})` : ""}
              </span>
              {accessibilityDetails && item.source ? (
                <SharedTooltipTrigger
                  render={
                    <Button
                      aria-label={contentsLabel}
                      aria-pressed={showingAccessibilityDetails}
                      disabled={editing}
                      onClick={() =>
                        setAccessibilityDetailsSrc(showingAccessibilityDetails ? null : item.src)
                      }
                      size="icon-micro"
                      variant="overlay"
                    />
                  }
                  label={contentsLabel}
                >
                  {showingAccessibilityDetails ? (
                    <ImageIcon className="size-3" aria-hidden="true" />
                  ) : (
                    <TextIcon className="size-3" aria-hidden="true" />
                  )}
                </SharedTooltipTrigger>
              ) : item.source ? (
                <SnapShotContentsButton source={item.source} side="top" />
              ) : null}
              {item.edit && !isVideo ? (
                <SharedTooltipTrigger
                  render={
                    <Button
                      ref={editButtonRef}
                      aria-label={gt`Draw on image`}
                      aria-pressed={editing}
                      disabled={showingAccessibilityDetails || editStatus.saving}
                      onClick={() => (editing ? cancelEdit() : setEditing(true))}
                      size="icon-micro"
                      variant={editing ? "default" : "overlay"}
                    />
                  }
                  label={gt`Draw on image`}
                >
                  <PencilIcon className="size-3" aria-hidden="true" />
                </SharedTooltipTrigger>
              ) : null}
              {onAttachFile ? (
                <AttachPreviewFileButton
                  source={actionsSource}
                  disabled={
                    (item.src === null && actionsSource.asset === undefined) ||
                    (!isVideo && failedImageSrc === item.src) ||
                    editing
                  }
                  onAttach={onAttachFile}
                />
              ) : null}
              {item.onCopySnapshot && (
                <div className="-my-1.5">
                  <SnapShotCopyButton onCopy={item.onCopySnapshot} />
                </div>
              )}
            </div>
          </div>
        </MediaActions>
        {showFilmstrip ? (
          <div className="absolute inset-x-0 bottom-0 z-20 mx-auto flex w-fit max-w-[var(--media-width)] max-sm:max-w-[calc(var(--media-width)-6rem)]">
            <ExpandedImageFilmstrip images={preview.images} index={index} onSelect={goToImage} />
          </div>
        ) : null}
        {neighbourAssets[0] ? (
          <NeighbourImagePrefetch
            environmentId={neighbourAssets[0].environmentId}
            resources={neighbourAssets.map((asset) => asset.resource)}
          />
        ) : null}
        {preview.images.length > 1 && (
          <Button
            type="button"
            size="icon"
            variant="media-navigation"
            className="right-0 top-auto bottom-0 translate-y-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
            aria-label={gt`Next media`}
            disabled={editing && editStatus.dirty}
            onClick={() => navigateImage(1)}
          >
            <ChevronRightIcon className="size-5" />
          </Button>
        )}
      </DialogPopup>
    </Dialog>
  );
});

// Keep preview state outside ChatView to isolate dialog renders.
type ExpandedImagePreviewState = {
  readonly threadKey: string;
  readonly preview: ExpandedImagePreview;
  readonly fromTimeline: boolean;
} | null;

const expandedImagePreviewAtom = Atom.make<ExpandedImagePreviewState>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("chat:expanded-image-preview"),
);

function ownedSrc(state: ExpandedImagePreviewState): string | null {
  const item = state?.preview.images[state.preview.index];
  return item?.ownsSrc === true ? item.src : null;
}

// The preview owns a blob URL made for it, so whatever replaces it releases that URL.
function setExpandedImagePreview(next: ExpandedImagePreviewState): void {
  const previous = ownedSrc(appAtomRegistry.get(expandedImagePreviewAtom));
  appAtomRegistry.set(expandedImagePreviewAtom, next);
  if (previous !== null && previous !== ownedSrc(next)) URL.revokeObjectURL(previous);
}

export function openExpandedImagePreview(
  threadKey: string,
  preview: ExpandedImagePreview,
  fromTimeline = false,
): void {
  setExpandedImagePreview({ threadKey, preview, fromTimeline });
}

function closeExpandedImagePreview(): void {
  setExpandedImagePreview(null);
}

// Leaving the thread's route (or the chat view) drops its preview.
registerThreadOverlay((threadKey) => {
  const current = appAtomRegistry.get(expandedImagePreviewAtom);
  if (current !== null && current.threadKey !== threadKey) closeExpandedImagePreview();
});

export function ExpandedImageDialogHost({
  threadKey,
  onAttachFile,
}: {
  readonly threadKey: string;
  readonly onAttachFile?: AttachPreviewFile | undefined;
}) {
  const state = useAtomValue(expandedImagePreviewAtom);
  if (state?.threadKey !== threadKey) return null;
  const { preview, fromTimeline } = state;
  return (
    <ExpandedImageDialog
      key={expandedImageKey(preview)}
      preview={preview}
      onClose={closeExpandedImagePreview}
      onAttachFile={fromTimeline ? onAttachFile : undefined}
    />
  );
}
