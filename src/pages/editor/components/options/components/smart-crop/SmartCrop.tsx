import { ImageLayer } from '@pages/editor/core/types/data';
import { editor } from '@stores/editor';
import { observer } from 'mobx-react';
import { useState, useRef, useEffect, useCallback } from 'react';
import Cropper, { ReactCropperElement, CropperProps } from 'react-cropper';
import 'cropperjs/dist/cropper.css';
import styles from './styles.module.less';
import { Modal, Button, Tooltip, Slider, InputNumber, Spin } from '@douyinfe/semi-ui';
import {
  Scissor,
  RotateLeft,
  RotateRight,
  Refresh,
  ZoomIn,
  ZoomOut,
  Move,
  Magic,
} from '@icon-park/react';
import classNames from 'classnames';

export interface IProps {}

interface AspectRatioOption {
  label: string;
  value: number | 'free';
  width?: number;
  height?: number;
}

interface DetectionResult {
  faces: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    confidence: number;
  }>;
  subjects: Array<{
    x: number;
    y: number;
    width: number;
    height: number;
    score: number;
  }>;
  focalPoint: {
    x: number;
    y: number;
  };
}

const ASPECT_RATIOS: AspectRatioOption[] = [
  { label: '自由', value: 'free' },
  { label: '原始', value: 'original', width: 0, height: 0 },
  { label: '1:1', value: 1, width: 1, height: 1 },
  { label: '4:3', value: 4 / 3, width: 4, height: 3 },
  { label: '3:4', value: 3 / 4, width: 3, height: 4 },
  { label: '16:9', value: 16 / 9, width: 16, height: 9 },
  { label: '9:16', value: 9 / 16, width: 9, height: 16 },
  { label: '3:2', value: 3 / 2, width: 3, height: 2 },
  { label: '2:3', value: 2 / 3, width: 2, height: 3 },
];

function SmartCrop(props: IProps) {
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState('');
  const [imageSize, setImageSize] = useState({ width: 0, height: 0 });
  const [aspectRatio, setAspectRatio] = useState<number | 'free' | 'original'>('original');
  const [currentRatio, setCurrentRatio] = useState<number | undefined>(undefined);
  const [rotation, setRotation] = useState(0);
  const [scaleX, setScaleX] = useState(1);
  const [scaleY, setScaleY] = useState(1);
  const [previewData, setPreviewData] = useState<{
    x: number;
    y: number;
    width: number;
    height: number;
    rotate: number;
    scaleX: number;
    scaleY: number;
  } | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [detectionResult, setDetectionResult] = useState<DetectionResult | null>(null);
  const [smartCropEnabled, setSmartCropEnabled] = useState(true);
  const [previewCanvas, setPreviewCanvas] = useState<HTMLCanvasElement | null>(null);
  const [originalAspectRatio, setOriginalAspectRatio] = useState(1);

  const cropperRef = useRef<ReactCropperElement>(null);
  const elementData = editor.getElementData() as ImageLayer;
  const previewCanvasRef = useRef<HTMLCanvasElement>(null);

  const loadImage = useCallback((url: string): Promise<HTMLImageElement> => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }, []);

  const detectFacesAndSubjects = useCallback(
    async (img: HTMLImageElement): Promise<DetectionResult> => {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        return {
          faces: [],
          subjects: [],
          focalPoint: { x: img.width / 2, y: img.height / 2 },
        };
      }

      canvas.width = img.width;
      canvas.height = img.height;
      ctx.drawImage(img, 0, 0);

      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;

      const faces: DetectionResult['faces'] = [];
      const subjects: DetectionResult['subjects'] = [];

      const sampleStep = Math.max(1, Math.floor(Math.min(canvas.width, canvas.height) / 100));
      const brightRegions: Array<{ x: number; y: number; brightness: number }> = [];
      const skinRegions: Array<{ x: number; y: number; skinScore: number }> = [];

      for (let y = 0; y < canvas.height; y += sampleStep) {
        for (let x = 0; x < canvas.width; x += sampleStep) {
          const idx = (y * canvas.width + x) * 4;
          const r = data[idx];
          const g = data[idx + 1];
          const b = data[idx + 2];

          const brightness = (r + g + b) / 3;
          const contrast = Math.abs(r - g) + Math.abs(g - b) + Math.abs(b - r);

          const skinScore =
            r > 95 && g > 40 && b > 20 && r > g && r > b && Math.abs(r - g) > 15
              ? 1
              : 0;

          if (brightness > 80 && brightness < 240 && contrast > 50) {
            brightRegions.push({ x, y, brightness });
          }

          if (skinScore > 0) {
            skinRegions.push({ x, y, skinScore });
          }
        }
      }

      const clusterPoints = (points: Array<{ x: number; y: number }>, minClusterSize: number) => {
        const clusters: Array<Array<{ x: number; y: number }>> = [];
        const clusterDistance = Math.min(canvas.width, canvas.height) * 0.15;

        for (const point of points) {
          let added = false;
          for (const cluster of clusters) {
            const centerX = cluster.reduce((sum, p) => sum + p.x, 0) / cluster.length;
            const centerY = cluster.reduce((sum, p) => sum + p.y, 0) / cluster.length;
            const distance = Math.sqrt(Math.pow(point.x - centerX, 2) + Math.pow(point.y - centerY, 2));

            if (distance < clusterDistance) {
              cluster.push(point);
              added = true;
              break;
            }
          }
          if (!added) {
            clusters.push([point]);
          }
        }

        return clusters.filter(c => c.length >= minClusterSize);
      };

      if (skinRegions.length > 0) {
        const faceClusters = clusterPoints(skinRegions, Math.max(3, skinRegions.length / 10));

        for (const cluster of faceClusters) {
          const xs = cluster.map(p => p.x);
          const ys = cluster.map(p => p.y);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);

          const width = maxX - minX + sampleStep * 2;
          const height = maxY - minY + sampleStep * 2;
          const size = Math.max(width, height) * 1.2;

          faces.push({
            x: Math.max(0, (minX + maxX) / 2 - size / 2),
            y: Math.max(0, (minY + maxY) / 2 - size / 2),
            width: Math.min(canvas.width, size),
            height: Math.min(canvas.height, size),
            confidence: Math.min(1, cluster.length / Math.max(1, skinRegions.length / 2)),
          });
        }
      }

      if (brightRegions.length > 0) {
        const subjectClusters = clusterPoints(brightRegions, Math.max(5, brightRegions.length / 20));

        for (const cluster of subjectClusters) {
          const xs = cluster.map(p => p.x);
          const ys = cluster.map(p => p.y);
          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const minY = Math.min(...ys);
          const maxY = Math.max(...ys);

          const width = maxX - minX + sampleStep;
          const height = maxY - minY + sampleStep;

          subjects.push({
            x: Math.max(0, minX - sampleStep),
            y: Math.max(0, minY - sampleStep),
            width: Math.min(canvas.width - minX + sampleStep, width + sampleStep * 2),
            height: Math.min(canvas.height - minY + sampleStep, height + sampleStep * 2),
            score: cluster.length / Math.max(1, brightRegions.length),
          });
        }
      }

      let focalX = canvas.width / 2;
      let focalY = canvas.height / 2;

      if (faces.length > 0) {
        faces.sort((a, b) => b.confidence - a.confidence);
        const primaryFace = faces[0];
        focalX = primaryFace.x + primaryFace.width / 2;
        focalY = primaryFace.y + primaryFace.height * 0.4;
      } else if (subjects.length > 0) {
        subjects.sort((a, b) => b.score - a.score);
        const primarySubject = subjects[0];
        focalX = primarySubject.x + primarySubject.width / 2;
        focalY = primarySubject.y + primarySubject.height / 2;
      } else {
        const thirdsX = canvas.width / 3;
        const thirdsY = canvas.height / 3;
        focalX = thirdsX + (Math.random() - 0.5) * thirdsX * 0.5;
        focalY = thirdsY + (Math.random() - 0.5) * thirdsY * 0.5;
      }

      return {
        faces,
        subjects,
        focalPoint: { x: focalX, y: focalY },
      };
    },
    []
  );

  const calculateSmartCropPosition = useCallback(
    (
      imageWidth: number,
      imageHeight: number,
      cropWidth: number,
      cropHeight: number,
      detection: DetectionResult
    ): { x: number; y: number } => {
      const { focalPoint, faces, subjects } = detection;

      let x = (imageWidth - cropWidth) / 2;
      let y = (imageHeight - cropHeight) / 2;

      const regions: Array<{ x: number; y: number; width: number; height: number; priority: number }> = [];

      for (const face of faces) {
        regions.push({
          x: face.x,
          y: face.y,
          width: face.width,
          height: face.height,
          priority: 3 + face.confidence,
        });
      }

      for (const subject of subjects) {
        regions.push({
          x: subject.x,
          y: subject.y,
          width: subject.width,
          height: subject.height,
          priority: 2 + subject.score,
        });
      }

      regions.push({
        x: focalPoint.x - 10,
        y: focalPoint.y - 10,
        width: 20,
        height: 20,
        priority: 1,
      });

      let totalScore = 0;
      let weightX = 0;
      let weightY = 0;

      for (const region of regions) {
        const regionCenterX = region.x + region.width / 2;
        const regionCenterY = region.y + region.height / 2;

        weightX += regionCenterX * region.priority;
        weightY += regionCenterY * region.priority;
        totalScore += region.priority;
      }

      if (totalScore > 0) {
        const idealCenterX = weightX / totalScore;
        const idealCenterY = weightY / totalScore;

        x = idealCenterX - cropWidth / 2;
        y = idealCenterY - cropHeight / 2;
      }

      const margin = Math.min(imageWidth, imageHeight) * 0.05;
      x = Math.max(-margin, Math.min(imageWidth - cropWidth + margin, x));
      y = Math.max(-margin, Math.min(imageHeight - cropHeight + margin, y));

      return { x, y };
    },
    []
  );

  const applySmartCrop = useCallback(() => {
    const cropper = cropperRef.current?.cropper;
    if (!cropper || !detectionResult || !smartCropEnabled) return;

    const imageData = cropper.getImageData();
    const canvasData = cropper.getCanvasData();

    let targetRatio = currentRatio;
    if (targetRatio === undefined) {
      const cropBoxData = cropper.getCropBoxData();
      targetRatio = cropBoxData.width / cropBoxData.height;
    }

    if (!targetRatio) return;

    const imageRatio = imageData.naturalWidth / imageData.naturalHeight;
    let cropWidth: number;
    let cropHeight: number;

    if (targetRatio > imageRatio) {
      cropWidth = imageData.naturalWidth;
      cropHeight = cropWidth / targetRatio;
    } else {
      cropHeight = imageData.naturalHeight;
      cropWidth = cropHeight * targetRatio;
    }

    const { x, y } = calculateSmartCropPosition(
      imageData.naturalWidth,
      imageData.naturalHeight,
      cropWidth,
      cropHeight,
      detectionResult
    );

    const scaleX = canvasData.width / imageData.naturalWidth;
    const scaleY = canvasData.height / imageData.naturalHeight;

    cropper.setData({
      x,
      y,
      width: cropWidth,
      height: cropHeight,
    });

    updatePreview();
  }, [detectionResult, smartCropEnabled, currentRatio, calculateSmartCropPosition]);

  const updatePreview = useCallback(() => {
    const cropper = cropperRef.current?.cropper;
    if (!cropper) return;

    const data = cropper.getData();
    setPreviewData({
      x: Math.round(data.x),
      y: Math.round(data.y),
      width: Math.round(data.width),
      height: Math.round(data.height),
      rotate: Math.round(data.rotate || 0),
      scaleX: data.scaleX || 1,
      scaleY: data.scaleY || 1,
    });

    const canvas = previewCanvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const containerWidth = 200;
    const containerHeight = 200;
    const previewRatio = data.width / data.height;
    let previewWidth: number;
    let previewHeight: number;

    if (previewRatio > 1) {
      previewWidth = containerWidth;
      previewHeight = containerWidth / previewRatio;
    } else {
      previewHeight = containerHeight;
      previewWidth = containerHeight * previewRatio;
    }

    canvas.width = previewWidth;
    canvas.height = previewHeight;

    const imageElement = cropper.getImageData();
    const img = new Image();
    img.onload = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();

      if (data.rotate) {
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate((data.rotate * Math.PI) / 180);
        ctx.translate(-canvas.width / 2, -canvas.height / 2);
      }

      if (data.scaleX !== 1 || data.scaleY !== 1) {
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.scale(data.scaleX || 1, data.scaleY || 1);
        ctx.translate(-canvas.width / 2, -canvas.height / 2);
      }

      ctx.drawImage(
        img,
        data.x,
        data.y,
        data.width,
        data.height,
        0,
        0,
        canvas.width,
        canvas.height
      );

      ctx.restore();
      setPreviewCanvas(canvas);
    };
    img.src = imageElement.src;
  }, []);

  const handleRatioChange = useCallback(
    (ratioOption: AspectRatioOption) => {
      const cropper = cropperRef.current?.cropper;
      if (!cropper) return;

      setAspectRatio(ratioOption.value);

      let newRatio: number | undefined;

      if (ratioOption.value === 'free') {
        newRatio = undefined;
        setCurrentRatio(undefined);
        cropper.setAspectRatio(NaN);
      } else if (ratioOption.value === 'original') {
        newRatio = originalAspectRatio;
        setCurrentRatio(originalAspectRatio);
        cropper.setAspectRatio(originalAspectRatio);
      } else {
        newRatio = ratioOption.value as number;
        setCurrentRatio(newRatio);
        cropper.setAspectRatio(newRatio);
      }

      if (smartCropEnabled && detectionResult) {
        setTimeout(applySmartCrop, 50);
      }
    },
    [originalAspectRatio, smartCropEnabled, detectionResult, applySmartCrop]
  );

  const handleRotate = useCallback((degrees: number) => {
    const cropper = cropperRef.current?.cropper;
    if (!cropper) return;

    cropper.rotate(degrees);
    const currentData = cropper.getData();
    setRotation((currentData.rotate || 0) % 360);
    updatePreview();
  }, [updatePreview]);

  const handleReset = useCallback(() => {
    const cropper = cropperRef.current?.cropper;
    if (!cropper) return;

    cropper.reset();
    setRotation(0);
    setScaleX(1);
    setScaleY(1);
    updatePreview();

    if (smartCropEnabled && detectionResult) {
      setTimeout(applySmartCrop, 50);
    }
  }, [updatePreview, smartCropEnabled, detectionResult, applySmartCrop]);

  const handleZoom = useCallback((delta: number) => {
    const cropper = cropperRef.current?.cropper;
    if (!cropper) return;

    cropper.zoom(delta);
    const imageData = cropper.getImageData();
    setScaleX(imageData.scaleX || 1);
    setScaleY(imageData.scaleY || 1);
    updatePreview();
  }, [updatePreview]);

  const handleCropEnd: CropperProps['cropend'] = useCallback(() => {
    updatePreview();
  }, [updatePreview]);

  const handleCropMove: CropperProps['cropmove'] = useCallback(() => {
    updatePreview();
  }, [updatePreview]);

  const handleConfirm = useCallback(() => {
    const cropper = cropperRef.current?.cropper;
    if (!cropper || !elementData) return;

    const size = cropper.getData();
    const { x, y, width, height, rotate, scaleX: cropScaleX, scaleY: cropScaleY } = size;

    elementData.cropSize = {
      x: ~~x,
      y: ~~y,
      width: ~~width,
      height: ~~height,
    };

    if (rotate) {
      elementData.rotation = ((elementData.rotation || 0) + rotate) % 360;
    }

    const scalex = elementData.width / elementData.cropSize.width;
    const scaley = elementData.height / elementData.cropSize.height;
    const scale = Math.min(scalex, scaley);

    elementData.width = ~~(elementData.cropSize.width * scale);
    elementData.height = ~~(elementData.cropSize.height * scale);

    if (cropScaleX !== 1 || cropScaleY !== 1) {
      elementData.flipx = cropScaleX < 0 ? !elementData.flipx : elementData.flipx;
      elementData.flipy = cropScaleY < 0 ? !elementData.flipy : elementData.flipy;
    }

    editor.updateCanvas();
    setVisible(false);
  }, [elementData]);

  useEffect(() => {
    if (visible) {
      const imageUrl = editor.store.setURL(elementData.url);
      setSrc(imageUrl);
      setRotation(elementData.rotation || 0);
      setOriginalAspectRatio(elementData.width / elementData.height);

      setIsAnalyzing(true);
      setDetectionResult(null);

      loadImage(imageUrl)
        .then(img => {
          setImageSize({ width: img.width, height: img.height });
          return detectFacesAndSubjects(img);
        })
        .then(result => {
          setDetectionResult(result);
          setIsAnalyzing(false);
        })
        .catch(() => {
          setDetectionResult({
            faces: [],
            subjects: [],
            focalPoint: {
              x: elementData.width / 2,
              y: elementData.height / 2,
            },
          });
          setIsAnalyzing(false);
        });
    }
  }, [visible, elementData, loadImage, detectFacesAndSubjects]);

  useEffect(() => {
    if (visible && !isAnalyzing && detectionResult && smartCropEnabled) {
      const timer = setTimeout(() => {
        applySmartCrop();
      }, 200);
      return () => clearTimeout(timer);
    }
  }, [visible, isAnalyzing, detectionResult, smartCropEnabled, applySmartCrop]);

  const getActiveRatioLabel = () => {
    if (aspectRatio === 'free') return '自由';
    if (aspectRatio === 'original') return '原始';
    const option = ASPECT_RATIOS.find(r => r.value === aspectRatio);
    return option?.label || '自定义';
  };

  return (
    <>
      <Tooltip content="智能裁剪">
        <a
          onClick={() => {
            setVisible(true);
          }}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '4px',
          }}
        >
          <Scissor size={20} color="var(--theme-icon)" />
        </a>
      </Tooltip>

      <Modal
        width={950}
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Magic size={20} color="var(--semi-color-primary)" />
            <span>智能裁剪</span>
            {detectionResult && detectionResult.faces.length > 0 && (
              <span
                style={{
                  fontSize: 12,
                  color: 'var(--semi-color-success)',
                  background: 'var(--semi-color-success-light-default)',
                  padding: '2px 8px',
                  borderRadius: 4,
                }}
              >
                检测到 {detectionResult.faces.length} 个人脸
              </span>
            )}
          </div>
        }
        maskClosable={false}
        footer={null}
        visible={visible}
        onCancel={() => setVisible(false)}
        className={styles.smartCropModal}
      >
        {visible && src && (
          <div className={styles.cropperContainer}>
            <div className={styles.aspectRatios}>
              {ASPECT_RATIOS.map(ratio => (
                <a
                  key={ratio.label}
                  className={classNames(styles.ratioBtn, {
                    [styles.active]: aspectRatio === ratio.value,
                    [styles.free]: ratio.value === 'free',
                  })}
                  onClick={() => handleRatioChange(ratio)}
                >
                  {ratio.label}
                </a>
              ))}
            </div>

            <div className={styles.controlsSection}>
              <div className={styles.controlGroup}>
                <div className={styles.controlItem}>
                  <span className={styles.controlLabel}>旋转</span>
                  <Button
                    className={styles.controlBtn}
                    icon={<RotateLeft size={16} />}
                    onClick={() => handleRotate(-90)}
                  >
                    -90°
                  </Button>
                  <Button
                    className={styles.controlBtn}
                    icon={<RotateRight size={16} />}
                    onClick={() => handleRotate(90)}
                  >
                    +90°
                  </Button>
                </div>

                <div className={styles.controlItem}>
                  <span className={styles.controlLabel}>缩放</span>
                  <Button
                    className={styles.controlBtn}
                    icon={<ZoomOut size={16} />}
                    onClick={() => handleZoom(-0.1)}
                  >
                    缩小
                  </Button>
                  <Button
                    className={styles.controlBtn}
                    icon={<ZoomIn size={16} />}
                    onClick={() => handleZoom(0.1)}
                  >
                    放大
                  </Button>
                </div>

                <div className={styles.controlItem}>
                  <Button
                    className={styles.controlBtn}
                    icon={<Refresh size={16} />}
                    onClick={handleReset}
                  >
                    重置
                  </Button>
                </div>

                <div className={styles.controlItem}>
                  <Button
                    className={classNames(styles.controlBtn, {
                      [styles.active]: smartCropEnabled,
                    })}
                    icon={<Magic size={16} />}
                    onClick={() => {
                      setSmartCropEnabled(!smartCropEnabled);
                      if (!smartCropEnabled && detectionResult) {
                        setTimeout(applySmartCrop, 50);
                      }
                    }}
                    style={{
                      background: smartCropEnabled
                        ? 'var(--semi-color-primary-light-default)'
                        : undefined,
                      borderColor: smartCropEnabled
                        ? 'var(--semi-color-primary)'
                        : undefined,
                    }}
                  >
                    {smartCropEnabled ? '智能定位开' : '智能定位关'}
                  </Button>
                </div>
              </div>
            </div>

            <div className={styles.cropperWrapper}>
              {isAnalyzing && (
                <div className={styles.loadingOverlay}>
                  <Spin size="large" />
                  <div className={styles.loadingText}>正在分析图片内容...</div>
                </div>
              )}

              {smartCropEnabled && detectionResult && !isAnalyzing && (
                <div className={styles.smartIndicator}>
                  <Magic size={14} />
                  智能定位已启用
                </div>
              )}

              <Cropper
                key={src + '_' + visible}
                src={src}
                style={{ height: 350, width: '100%' }}
                initialAspectRatio={elementData.width / elementData.height}
                data={{ ...(elementData.cropSize || {}) }}
                minCropBoxHeight={10}
                minCropBoxWidth={10}
                highlight={true}
                background={false}
                checkOrientation={false}
                viewMode={1}
                autoCrop={true}
                guides={true}
                center={true}
                zoomable={true}
                zoomOnWheel={true}
                zoomOnTouch={true}
                cropBoxMovable={true}
                cropBoxResizable={true}
                toggleDragModeOnDblclick={true}
                dragMode="move"
                rotatable={true}
                scalable={true}
                ref={cropperRef}
                cropend={handleCropEnd}
                cropmove={handleCropMove}
                ready={() => {
                  if (elementData.cropSize) {
                    const cropper = cropperRef.current?.cropper;
                    if (cropper) {
                      cropper.setData(elementData.cropSize);
                    }
                  }
                  updatePreview();
                }}
              />
            </div>

            <div className={styles.previewSection}>
              <div className={styles.previewTitle}>裁剪预览</div>
              <div className={styles.previewContainer}>
                <div
                  className={styles.previewBox}
                  style={{
                    width: previewData
                      ? Math.min(200, 200 * (previewData.width / previewData.height))
                      : 200,
                    height: previewData
                      ? Math.min(200, 200 * (previewData.height / previewData.width))
                      : 200,
                  }}
                >
                  <canvas
                    ref={previewCanvasRef}
                    style={{
                      width: '100%',
                      height: '100%',
                      display: previewData ? 'block' : 'none',
                    }}
                  />
                  {!previewData && (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--semi-color-text-2)',
                        fontSize: 12,
                      }}
                    >
                      移动裁剪框查看预览
                    </div>
                  )}
                </div>
                <div className={styles.previewInfo}>
                  {previewData && (
                    <>
                      <div className={styles.infoRow}>
                        <span className={styles.label}>裁剪位置:</span>
                        <span className={styles.value}>
                          X: {previewData.x}, Y: {previewData.y}
                        </span>
                      </div>
                      <div className={styles.infoRow}>
                        <span className={styles.label}>裁剪尺寸:</span>
                        <span className={styles.value}>
                          {previewData.width} × {previewData.height}px
                        </span>
                      </div>
                      <div className={styles.infoRow}>
                        <span className={styles.label}>旋转角度:</span>
                        <span className={styles.value}>{previewData.rotate}°</span>
                      </div>
                      <div className={styles.infoRow}>
                        <span className={styles.label}>裁剪比例:</span>
                        <span className={styles.value}>{getActiveRatioLabel()}</span>
                      </div>
                      <div className={styles.infoRow}>
                        <span className={styles.label}>原始尺寸:</span>
                        <span className={styles.value}>
                          {imageSize.width} × {imageSize.height}px
                        </span>
                      </div>
                      {detectionResult && detectionResult.faces.length > 0 && (
                        <div className={styles.infoRow}>
                          <span className={styles.label}>检测到:</span>
                          <span className={styles.value} style={{ color: 'var(--semi-color-success)' }}>
                            {detectionResult.faces.length} 个人脸
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className={styles.footerBtns}>
              <Button onClick={() => setVisible(false)} type="danger" size="large">
                取消
              </Button>
              <Button onClick={handleReset} size="large">
                重置
              </Button>
              <Button
                onClick={handleConfirm}
                type="primary"
                size="large"
                icon={<Scissor size={18} />}
              >
                确认裁剪
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export default observer(SmartCrop);
