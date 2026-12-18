import {
  Close,
  ZoomIn,
  ZoomOut,
  ChevronLeft,
  ChevronRight,
  PauseRounded,
  PlayArrowRounded,
} from '@mui/icons-material';
import { useEffect, useRef, useState } from 'react';
import {
  Box,
  Button,
  Card,
  Typography,
  IconButton,
  useMediaQuery,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
} from '@mui/material';
import { Meetup } from '../netlify/functions/meetup';
import { meetupsApi } from '../netlify/services/meetups';
import { imagesApi } from '../netlify/services/images';
import { getUserId } from '../utils/user';
import { useGlobalSnackbar } from '../context/app';

export default function MeetupFeedback({
  meetup,
  onSaved,
  managementOnly = false,
  showManagement = true,
}: {
  managementOnly?: boolean;
  showManagement?: boolean;
  meetup: Meetup;
  onSaved: (value: Meetup) => void;
}) {
  const [images, setImages] = useState(meetup.feedback_images || []);
  useEffect(() => {
    setImages(meetup.feedback_images || []);
    setIndex(0);
  }, [meetup.feedback_images]);
  const [index, setIndex] = useState(0);
  const [preview, setPreview] = useState(false);
  const [zoom, setZoom] = useState(false);
  const previewTouch = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [manage, setManage] = useState(false);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [visible, setVisible] = useState(false);
  const gallery = useRef<HTMLDivElement>(null);
  const touchStart = useRef<number | null>(null);
  const reduceMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { threshold: 0.3 }
    );
    if (gallery.current) observer.observe(gallery.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (
      preview ||
      paused ||
      hovered ||
      busy ||
      !visible ||
      reduceMotion ||
      images.length < 2
    )
      return;
    const timer = window.setInterval(() => {
      if (!document.hidden)
        setIndex((current) => (current + 1) % images.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [
    preview,
    paused,
    hovered,
    busy,
    visible,
    reduceMotion,
    images.length,
    index,
  ]);
  const snackbar = useGlobalSnackbar();
  const save = async (next: string[]) => {
    const response = await meetupsApi.update(String(meetup.id), {
      user_id: getUserId(),
      feedback_images: next,
    });
    if (!response.success) throw new Error(response.error || '保存失败');
    setImages(next);
    setIndex(0);
    onSaved({ ...meetup, feedback_images: next });
  };
  return (
    <Card
      className={
        !managementOnly && images.length ? 'invitation-feedback' : undefined
      }
      ref={gallery}
      sx={{
        p: 0,
        mb: managementOnly ? 0 : 1.5,
        bgcolor: 'transparent',
        boxShadow: 'none',
        overflow: 'visible',
      }}
    >
      {!managementOnly && !!images.length && (
        <>
          <Typography className="invitation-eyebrow">
            MEMORIES · 来自参与者的声音
          </Typography>
          <Typography variant="h6">
            往期活动反馈<span className="invitation-spark"> ✦</span>
          </Typography>
        </>
      )}
      {!managementOnly && !!images.length && (
        <>
          <Box
            role="region"
            aria-roledescription="轮播"
            aria-label="往期活动反馈图片"
            onMouseEnter={() => setHovered(true)}
            onMouseLeave={() => setHovered(false)}
            onTouchStart={(event) => {
              touchStart.current = event.touches[0].clientX;
              setHovered(true);
            }}
            onTouchEnd={(event) => {
              if (touchStart.current !== null) {
                const delta =
                  event.changedTouches[0].clientX - touchStart.current;
                if (Math.abs(delta) > 40)
                  setIndex(
                    (current) =>
                      (current + (delta < 0 ? 1 : images.length - 1)) %
                      images.length
                  );
              }
              touchStart.current = null;
              setHovered(false);
            }}
            onTouchCancel={() => {
              touchStart.current = null;
              setHovered(false);
            }}
            sx={{
              position: 'relative',
              mt: 2,
              borderRadius: 2,
              overflow: 'visible',
              touchAction: 'pan-y',
              bgcolor: 'transparent',
            }}
          >
            <Box
              className="feedback-controls"
              sx={{
                display: 'flex',
                alignItems: 'center',
                minHeight: images.length > 1 ? 40 : 24,
                gap: 0.5,
              }}
            >
              <Typography
                sx={{
                  fontSize: 13,
                  fontVariantNumeric: 'tabular-nums',
                  color: '#80766e',
                }}
              >
                <Box component="span" sx={{ color: '#333', fontWeight: 600 }}>
                  {String(index + 1).padStart(2, '0')}
                </Box>{' '}
                / {String(images.length).padStart(2, '0')}
              </Typography>
              {images.length > 1 && (
                <Box sx={{ display: 'flex', gap: 0.5 }}>
                  <IconButton
                    aria-label={paused ? '自动播放' : '暂停播放'}
                    onClick={() => setPaused((value) => !value)}
                  >
                    {paused ? (
                      <PlayArrowRounded fontSize="small" />
                    ) : (
                      <PauseRounded fontSize="small" />
                    )}
                  </IconButton>
                </Box>
              )}
            </Box>

            <Box
              sx={{
                position: 'relative',
                width: '100%',
                overflow: 'visible',
              }}
            >
              {images.map((src, i) => (
                <Box
                  component="img"
                  key={`${src}-${i}`}
                  src={src}
                  alt={`活动反馈 ${i + 1}`}
                  aria-hidden={i !== index}
                  role="button"
                  tabIndex={i === index ? 0 : -1}
                  aria-label={`放大查看反馈图片 ${i + 1}`}
                  onClick={() => {
                    setZoom(false);
                    setPreview(true);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      setZoom(false);
                      setPreview(true);
                    }
                  }}
                  sx={{
                    display: i === index ? 'block' : 'none',
                    width: '100%',
                    height: 'auto',
                    cursor: 'zoom-in',
                    animation: reduceMotion
                      ? 'none'
                      : 'feedback-image-enter 300ms ease-out',
                  }}
                />
              ))}
              {images.length > 1 && (
                <>
                  <IconButton
                    disableRipple
                    className="feedback-image-arrow"
                    aria-label="上一张"
                    onClick={() =>
                      setIndex((index + images.length - 1) % images.length)
                    }
                    sx={{
                      left: '-26px',
                      justifyContent: 'flex-start',
                      pl: '2px',
                    }}
                  >
                    <ChevronLeft />
                  </IconButton>
                  <IconButton
                    disableRipple
                    className="feedback-image-arrow"
                    aria-label="下一张"
                    onClick={() => setIndex((index + 1) % images.length)}
                    sx={{
                      right: '-26px',
                      justifyContent: 'flex-end',
                      pr: '2px',
                    }}
                  >
                    <ChevronRight />
                  </IconButton>
                </>
              )}
            </Box>
          </Box>
        </>
      )}
      <Dialog
        fullScreen
        open={preview && !!images.length}
        onClose={() => setPreview(false)}
        aria-label="反馈图片预览"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            setIndex(
              (current) => (current + images.length - 1) % images.length
            );
            setZoom(false);
          }
          if (event.key === 'ArrowRight') {
            setIndex((current) => (current + 1) % images.length);
            setZoom(false);
          }
        }}
        slotProps={{ paper: { sx: { bgcolor: '#171717', color: '#fff' } } }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            px: 2,
            pt: 'env(safe-area-inset-top)',
            flexShrink: 0,
          }}
        >
          <Typography>
            {index + 1} / {images.length}
          </Typography>
          <Box>
            <IconButton
              aria-label={zoom ? '适应屏幕' : '放大图片'}
              onClick={() => setZoom((value) => !value)}
              sx={{ color: '#fff', width: 48, height: 48 }}
            >
              {zoom ? <ZoomOut /> : <ZoomIn />}
            </IconButton>
            <IconButton
              aria-label="关闭预览"
              onClick={() => setPreview(false)}
              sx={{ color: '#fff', width: 48, height: 48 }}
            >
              <Close />
            </IconButton>
          </Box>
        </Box>
        <Box
          sx={{
            position: 'relative',
            display: 'flex',
            flexDirection: 'column',
            flex: 1,
            minHeight: 0,
          }}
        >
          {images.length > 1 && (
            <IconButton
              aria-label="预览上一张"
              onClick={() => {
                setIndex((index + images.length - 1) % images.length);
                setZoom(false);
              }}
              disableRipple
              className="feedback-image-arrow"
              sx={{ left: 0, justifyContent: 'flex-start', pl: '2px' }}
            >
              <ChevronLeft />
            </IconButton>
          )}
          <Box
            key={`${index}-${zoom}`}
            sx={{
              overflow: 'auto',
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              touchAction: zoom ? 'pan-x pan-y pinch-zoom' : 'pan-y pinch-zoom',
            }}
            onTouchStart={(event) => {
              previewTouch.current =
                event.touches.length === 1 ? event.touches[0].clientX : null;
            }}
            onTouchEnd={(event) => {
              if (!zoom && previewTouch.current !== null && images.length > 1) {
                const delta =
                  event.changedTouches[0].clientX - previewTouch.current;
                if (Math.abs(delta) > 50)
                  setIndex(
                    (current) =>
                      (current + (delta < 0 ? 1 : images.length - 1)) %
                      images.length
                  );
              }
              previewTouch.current = null;
            }}
          >
            <Box
              component="img"
              src={images[index]}
              alt={`往期活动反馈 ${index + 1}`}
              onClick={() => setZoom((value) => !value)}
              sx={{
                display: 'block',
                width: zoom ? '200%' : '100%',
                maxWidth: 'none',
                height: 'auto',
                cursor: zoom ? 'zoom-out' : 'zoom-in',
              }}
            />
          </Box>
          {images.length > 1 && (
            <IconButton
              aria-label="预览下一张"
              onClick={() => {
                setIndex((index + 1) % images.length);
                setZoom(false);
              }}
              disableRipple
              className="feedback-image-arrow"
              sx={{ right: 0, justifyContent: 'flex-end', pr: '2px' }}
            >
              <ChevronRight />
            </IconButton>
          )}
        </Box>
      </Dialog>
      {showManagement &&
        getUserId() &&
        String(getUserId()) === String(meetup.user_id) && (
          <Box sx={{ mt: managementOnly ? 0 : 2 }}>
            <Button
              onClick={() => setManage((value) => !value)}
              sx={{ fontSize: 11 }}
            >
              管理反馈图片
            </Button>
            <Dialog
              open={manage}
              onClose={() => {
                if (!busy) setManage(false);
              }}
              maxWidth="sm"
              fullWidth
            >
              <DialogTitle>管理反馈图片</DialogTitle>
              <DialogContent>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mb: 2 }}>
                  {images.map((src, i) => (
                    <Button
                      key={`${src}-${i}`}
                      onClick={() => setIndex(i)}
                      aria-label={`选择第 ${i + 1} 张`}
                      sx={{
                        p: 0.5,
                        border:
                          i === index
                            ? '2px solid #ff7f50'
                            : '2px solid transparent',
                      }}
                    >
                      <Box
                        component="img"
                        src={src}
                        alt={`反馈 ${i + 1}`}
                        sx={{ width: 72, height: 72, objectFit: 'contain' }}
                      />
                    </Button>
                  ))}
                </Box>
                <Button component="label" disabled={busy}>
                  {busy ? '上传保存中…' : '上传反馈图片（可多选）'}
                  <input
                    hidden
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    multiple
                    onChange={async (event) => {
                      const files = Array.from(event.target.files || []);
                      event.target.value = '';
                      if (!files.length) return;
                      setBusy(true);
                      try {
                        if (
                          files.some(
                            (file) =>
                              ![
                                'image/jpeg',
                                'image/png',
                                'image/webp',
                              ].includes(file.type) ||
                              file.size > 5 * 1024 * 1024
                          )
                        )
                          throw new Error(
                            '请选择 JPG、PNG、WebP 图片，每张不超过 5MB'
                          );
                        const uploaded: string[] = [];
                        for (const file of files) {
                          const data = await new Promise<string>(
                            (resolve, reject) => {
                              const reader = new FileReader();
                              reader.onload = () =>
                                resolve(String(reader.result));
                              reader.onerror = reject;
                              reader.readAsDataURL(file);
                            }
                          );
                          const response = await imagesApi.upload(data);
                          if (!response.success || !response.data?.url)
                            throw new Error(response.error || '图片上传失败');
                          uploaded.push(response.data.url);
                        }
                        await save([...images, ...uploaded]);
                        snackbar.success('反馈图片已保存');
                      } catch (error) {
                        snackbar.error(
                          error instanceof Error ? error.message : '上传失败'
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  />
                </Button>
                {!!images.length && (
                  <Button
                    disabled={busy}
                    color="error"
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await save(images.filter((_, i) => i !== index));
                      } catch {
                        snackbar.error('删除失败');
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    删除当前图片
                  </Button>
                )}
              </DialogContent>
              <DialogActions>
                <Button disabled={busy} onClick={() => setManage(false)}>
                  完成
                </Button>
              </DialogActions>
            </Dialog>
          </Box>
        )}
    </Card>
  );
}
