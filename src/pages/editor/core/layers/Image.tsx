import React, { useEffect, useMemo, useRef } from 'react';
import { Box, Image, PointerEvent } from 'leafer-ui';
import { LayerProps } from '../types/helper';
import { ImageLayer, MosaicPath, MosaicPoint } from '../types/data';
import useLayerBaseStyle from '../hooks/useLayerBaseStyle';
import type { IImagePaint } from '@leafer-ui/interface';
import { getFileExtension } from '../tools/utils';
import { utils } from '../tools';
import { editor } from '@stores/editor';
import { observer } from 'mobx-react';

function ImageComp(props: LayerProps) {
  const layer = props.layer as ImageLayer;
  const svgstr = useRef('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const originalImageDataRef = useRef<ImageData | null>(null);
  const isDrawingRef = useRef(false);
  const currentPathRef = useRef<MosaicPath | null>(null);
  const originalEditableRef = useRef(props.isChild ? false : true);
  const isMosaicActiveRef = useRef(false);
  
  const [imgBox, imgUI] = useMemo<[Box, Image]>(() => {
    const box = new Box({
      editable: props.isChild ? false : true,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      rotation: layer.rotation,
      opacity: layer.opacity,
      fill: 'rgba(0,0,0,0.0)',
      hoverStyle: {
        stroke: '#000',
      },
    });
    box.id = layer.id;
    box.zIndex = props.zIndex;
    const img = new Image({
      fill: {
        type: 'image',
        mode: 'clip',
        url: props.store.setURL(layer.url),
      },
      around: 'center',
      x: layer.width / 2,
      y: layer.height / 2,
      width: layer.width,
      height: layer.height,
      cornerRadius: [...layer.cornerRadius],
      shadow: { ...layer.shadow },
      stroke: layer.border.stroke,
      dashPattern: layer.border.dashPattern,
      dashOffset: layer.border.dashOffset,
      strokeWidth: layer.border.visible ? layer.border.strokeWidth : 0,
    });
    box.add(img as any);
    props.parent!.add(box as any);
    return [box, img];
  }, []);

  useLayerBaseStyle(layer, imgBox as any, props.store, props.zIndex);

  const replaceColor = (txt: string) => {
    if (!layer.svgColorType) {
      layer.svgColorType = 'more';
    }
    if (layer.svgColorType === 'one') {
      if (layer.svgColors && layer.svgColors[0]) {
        txt = utils.replaceSveColor(txt, layer.svgColors[0] || '#000000');
      }
    } else {
      if (layer.svgColors && layer.svgColors.length) {
        txt = utils.replaceSveColor(txt, layer.svgColors);
      }
    }
    return 'data:image/svg+xml,' + encodeURIComponent(txt);
  };

  const svgHTML = async (url: string) => {
    const ext = getFileExtension(url);
    if (svgstr.current) {
      return replaceColor(svgstr.current);
    }
    if (ext === 'svg') {
      return await fetch(url)
        .then(async response => {
          if (response.ok) {
            const txt = await response.text();
            svgstr.current = txt;
            return replaceColor(txt);
          }
          throw new Error('Network response was not ok.');
        })
        .catch(error => {
          console.error('There has been a problem with your fetch operation:', error);
        });
    } else {
      return url;
    }
  };

  const createCanvas = () => {
    if (!canvasRef.current) {
      const canvas = document.createElement('canvas');
      canvas.width = layer.width;
      canvas.height = layer.height;
      canvasRef.current = canvas;
    }
    return canvasRef.current;
  };

  const loadImageToCanvas = async (url: string): Promise<boolean> => {
    const canvas = createCanvas();
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;

    return new Promise((resolve) => {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        const { x, y, width, height } = layer.cropSize || {
          x: 0,
          y: 0,
          width: img.naturalWidth || img.width,
          height: img.naturalHeight || img.height,
        };
        
        canvas.width = layer.width;
        canvas.height = layer.height;
        
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(
          img,
          x, y, width, height,
          0, 0, layer.width, layer.height
        );
        
        if (!originalImageDataRef.current) {
          originalImageDataRef.current = ctx.getImageData(0, 0, canvas.width, canvas.height);
        }
        
        resolve(true);
      };
      img.onerror = () => {
        resolve(false);
      };
      img.src = url;
    });
  };

  const applyMosaicToCanvas = (
    centerX: number,
    centerY: number,
    brushSize: number,
    blockSize: number,
    isErase: boolean
  ) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const radius = brushSize / 2;
    
    if (isErase && originalImageDataRef.current) {
      const originalData = originalImageDataRef.current;
      const currentData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy <= radius * radius) {
            const px = Math.floor(centerX + dx);
            const py = Math.floor(centerY + dy);
            
            if (px >= 0 && px < canvas.width && py >= 0 && py < canvas.height) {
              const idx = (py * canvas.width + px) * 4;
              currentData.data[idx] = originalData.data[idx];
              currentData.data[idx + 1] = originalData.data[idx + 1];
              currentData.data[idx + 2] = originalData.data[idx + 2];
              currentData.data[idx + 3] = originalData.data[idx + 3];
            }
          }
        }
      }
      
      ctx.putImageData(currentData, 0, 0);
    } else {
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imageData.data;
      
      for (let dy = -radius; dy <= radius; dy++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (dx * dx + dy * dy <= radius * radius) {
            const px = Math.floor(centerX + dx);
            const py = Math.floor(centerY + dy);
            
            if (px >= 0 && px < canvas.width && py >= 0 && py < canvas.height) {
              const blockX = Math.floor(px / blockSize) * blockSize;
              const blockY = Math.floor(py / blockSize) * blockSize;
              
              let r = 0, g = 0, b = 0, a = 0, count = 0;
              
              for (let by = 0; by < blockSize && blockY + by < canvas.height; by++) {
                for (let bx = 0; bx < blockSize && blockX + bx < canvas.width; bx++) {
                  const bidx = ((blockY + by) * canvas.width + (blockX + bx)) * 4;
                  r += data[bidx];
                  g += data[bidx + 1];
                  b += data[bidx + 2];
                  a += data[bidx + 3];
                  count++;
                }
              }
              
              if (count > 0) {
                r = Math.floor(r / count);
                g = Math.floor(g / count);
                b = Math.floor(b / count);
                a = Math.floor(a / count);
              }
              
              const idx = (py * canvas.width + px) * 4;
              data[idx] = r;
              data[idx + 1] = g;
              data[idx + 2] = b;
              data[idx + 3] = a;
            }
          }
        }
      }
      
      ctx.putImageData(imageData, 0, 0);
    }
  };

  const updateImageFromCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    
    const dataUrl = canvas.toDataURL('image/png');
    (imgUI.fill as IImagePaint) = {
      url: dataUrl,
      type: 'image',
      mode: 'clip',
    };
  };

  const getLocalCoordsFromClient = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const world = imgBox.getWorldPointByClient({ x: clientX, y: clientY });
    if (!world) return null;
    
    const local = imgBox.getLocalPoint(world);
    if (!local) return null;
    
    let x = local.x + layer.width / 2;
    let y = local.y + layer.height / 2;
    
    if (layer.flipx) {
      x = layer.width - x;
    }
    if (layer.flipy) {
      y = layer.height - y;
    }
    
    return { x, y };
  };

  const isCurrentLayerActive = () => {
    return (
      isMosaicActiveRef.current &&
      editor.selectedElementIds.length === 1 &&
      editor.selectedElementIds[0] === layer.id
    );
  };

  const handleNativeMouseDown = async (e: MouseEvent) => {
    if (!isCurrentLayerActive()) return;
    
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    
    const coords = getLocalCoordsFromClient(e.clientX, e.clientY);
    if (!coords) return;
    
    const url = props.store.setURL(layer.url);
    await loadImageToCanvas(url);
    
    if (layer.mosaicPaths && layer.mosaicPaths.length > 0 && !originalImageDataRef.current) {
      applyAllMosaicPaths();
    }
    
    isDrawingRef.current = true;
    
    const brushSize = layer.mosaicBrushSize || 20;
    const blockSize = layer.mosaicBlockSize || 10;
    const isErase = editor.mosaicEraseMode;
    
    currentPathRef.current = {
      id: utils.createID(),
      points: [{ x: coords.x, y: coords.y }],
      brushSize,
      blockSize,
      isErase,
    };
    
    applyMosaicToCanvas(coords.x, coords.y, brushSize, blockSize, isErase);
    updateImageFromCanvas();
  };

  const handleNativeMouseMove = (e: MouseEvent) => {
    if (!isDrawingRef.current || !currentPathRef.current) return;
    
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    
    const coords = getLocalCoordsFromClient(e.clientX, e.clientY);
    if (!coords) return;
    
    const lastPoint = currentPathRef.current.points[currentPathRef.current.points.length - 1];
    const dist = Math.sqrt(Math.pow(coords.x - lastPoint.x, 2) + Math.pow(coords.y - lastPoint.y, 2));
    
    if (dist > 2) {
      const steps = Math.ceil(dist / 2);
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const interpX = lastPoint.x + (coords.x - lastPoint.x) * t;
        const interpY = lastPoint.y + (coords.y - lastPoint.y) * t;
        
        currentPathRef.current.points.push({ x: interpX, y: interpY });
        applyMosaicToCanvas(
          interpX,
          interpY,
          currentPathRef.current.brushSize,
          currentPathRef.current.blockSize,
          currentPathRef.current.isErase
        );
      }
      updateImageFromCanvas();
    }
  };

  const handleNativeMouseUp = (e: MouseEvent) => {
    if (!isDrawingRef.current || !currentPathRef.current) return;
    
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();
    
    isDrawingRef.current = false;
    
    if (currentPathRef.current.points.length > 0) {
      if (!layer.mosaicPaths) {
        layer.mosaicPaths = [];
      }
      layer.mosaicPaths.push(currentPathRef.current);
      
      layer._dirty = layer._dirty + '1';
      
      editor.record({
        type: 'update',
        desc: currentPathRef.current.isErase ? '擦除马赛克' : '涂抹马赛克',
      });
    }
    
    currentPathRef.current = null;
  };

  const applyAllMosaicPaths = () => {
    if (!layer.mosaicPaths || layer.mosaicPaths.length === 0) return;
    
    const canvas = canvasRef.current;
    if (!canvas || !originalImageDataRef.current) return;
    
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    
    ctx.putImageData(originalImageDataRef.current, 0, 0);
    
    layer.mosaicPaths.forEach(path => {
      path.points.forEach(point => {
        applyMosaicToCanvas(point.x, point.y, path.brushSize, path.blockSize, path.isErase);
      });
    });
    
    updateImageFromCanvas();
  };

  useEffect(() => {
    const url = props.store.setURL(layer.url);
    svgHTML(url).then(u => {
      const { x, y, width, height } = layer.cropSize || {
        x: 0,
        y: 0,
        width: layer.naturalWidth,
        height: layer.naturalHeight,
      };
      const scaleX = layer.width / width;
      const scaleY = layer.height / height;

      (imgUI.fill as IImagePaint) = {
        url: u || '',
        type: 'image',
        mode: 'clip',
        scale: { x: scaleX, y: scaleY },
        offset: { x: -x * scaleX, y: -y * scaleX },
      };
    });

    imgUI.width = layer.width;
    imgUI.height = layer.height;
    imgUI.x = layer.width / 2;
    imgUI.y = layer.height / 2;

    imgBox.width = layer.width;
    imgBox.height = layer.height;

    if (layer.flipx) {
      imgUI.scaleX = -1;
    } else {
      imgUI.scaleX = 1;
    }
    if (layer.flipy) {
      imgUI.scaleY = -1;
    } else {
      imgUI.scaleY = 1;
    }

    imgUI.cornerRadius = layer.cornerRadius ? [...layer.cornerRadius] : undefined;
  }, [
    layer.width,
    layer.height,
    layer.flipx,
    layer.flipy,
    layer.cornerRadius,
    layer.url,
    layer.cropSize,
    layer.svgColorType,
    layer.svgColors,
  ]);

  useEffect(() => {
    const isMosaicActive = editor.mosaicToolActive && editor.selectedElementIds[0] === layer.id;
    isMosaicActiveRef.current = isMosaicActive;
    
    if (isMosaicActive) {
      imgBox.editable = false;
      imgBox.cursor = 'crosshair';
    } else {
      imgBox.editable = originalEditableRef.current;
      imgBox.cursor = 'default';
    }
  }, [editor.mosaicToolActive, editor.selectedElementIds]);

  useEffect(() => {
    const handleMouseDownWrapper = (e: MouseEvent) => {
      if (isCurrentLayerActive()) {
        handleNativeMouseDown(e);
      }
    };
    
    const handleMouseMoveWrapper = (e: MouseEvent) => {
      if (isCurrentLayerActive()) {
        handleNativeMouseMove(e);
      }
    };
    
    const handleMouseUpWrapper = (e: MouseEvent) => {
      if (isCurrentLayerActive()) {
        handleNativeMouseUp(e);
      }
    };
    
    document.addEventListener('mousedown', handleMouseDownWrapper, true);
    document.addEventListener('mousemove', handleMouseMoveWrapper, true);
    document.addEventListener('mouseup', handleMouseUpWrapper, true);
    
    return () => {
      document.removeEventListener('mousedown', handleMouseDownWrapper, true);
      document.removeEventListener('mousemove', handleMouseMoveWrapper, true);
      document.removeEventListener('mouseup', handleMouseUpWrapper, true);
    };
  }, []);

  useEffect(() => {
    props.store.controlScaleFuns[layer.id] = () => {
      imgUI.width = layer.width;
      imgUI.height = layer.height;
      imgUI.x = layer.width / 2;
      imgUI.y = layer.height / 2;

      const { x, y, width, height } = layer.cropSize || {
        x: 0,
        y: 0,
        width: layer.naturalWidth,
        height: layer.naturalHeight,
      };
      const scaleX = layer.width / width;
      const scaleY = layer.height / height;
      svgHTML(props.store.setURL(layer.url)).then(u => {
        (imgUI.fill as IImagePaint) = {
          url: u || '',
          type: 'image',
          mode: 'clip',
          scale: { x: scaleX, y: scaleY },
          offset: { x: -x * scaleX, y: -y * scaleX },
        };
      });
    };
    return () => {
      delete props.store.controlScaleFuns[layer.id];
      imgBox.remove();
    };
  }, []);

  return null;
}

export default observer(ImageComp);
