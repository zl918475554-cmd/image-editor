import { useEffect, useState } from 'react';
import { DragItemCls } from './dragItemCls';
import styles from './styles.module.less';
import type { SourceItem } from '../../types';
import { Time, Music, Text, ColorFilter } from '@icon-park/react';
import $ from 'jquery';
import { editor } from '@stores/editor';
import { addItem, addTextItem, addImageItem } from '@pages/editor/components/sources/addItem';
import { pubsub, util } from '@utils/index';
import { ImageLayer, GroupLayer, BaseLayer } from '@pages/editor/core/types/data';
import { Toast } from '@douyinfe/semi-ui';

export interface IProps {}

export default function DragItem(props: IProps) {
  const [item, setItem] = useState<SourceItem>(null);
  const [position, setPosition] = useState({ x: 0, y: 0 });

  const findImageLayerAtPosition = (x: number, y: number): ImageLayer | null => {
    const { scaleX, scaleY, x: appx, y: appy } = editor.store.app;
    const findInLayers = (layers: BaseLayer[]): ImageLayer | null => {
      for (let i = layers.length - 1; i >= 0; i--) {
        const layer = layers[i];
        if (layer._hide || layer._lock) continue;

        if (layer.type === 'image') {
          const imgLayer = layer as ImageLayer;
          const { x: layerX, y: layerY, width, height, rotation } = imgLayer;

          const isPointInRect = (
            px: number, py: number,
            cx: number, cy: number,
            w: number, h: number,
            angle: number
          ): boolean => {
            const rad = (-angle * Math.PI) / 180;
            const cos = Math.cos(rad);
            const sin = Math.sin(rad);

            const dx = px - cx;
            const dy = py - cy;

            const localX = dx * cos - dy * sin;
            const localY = dx * sin + dy * cos;

            return (
              localX >= -w / 2 &&
              localX <= w / 2 &&
              localY >= -h / 2 &&
              localY <= h / 2
            );
          };

          if (isPointInRect(x, y, layerX, layerY, width, height, rotation || 0)) {
            return imgLayer;
          }
        }

        if ((layer as GroupLayer).childs) {
          const found = findInLayers((layer as GroupLayer).childs);
          if (found) return found;
        }
      }
      return null;
    };

    return findInLayers(editor.pageData.layers);
  };

  const replaceImageLayer = async (
    targetLayer: ImageLayer,
    newItem: SourceItem,
    mode: 'keepRatio' | 'fitContainer' = 'keepRatio'
  ) => {
    const newUrl = newItem.urls.url;
    const naturalWidth = newItem.attrs?.naturalWidth || newItem.attrs?.width || 0;
    const naturalHeight = newItem.attrs?.naturalHeight || newItem.attrs?.height || 0;

    const originalWidth = targetLayer.width;
    const originalHeight = targetLayer.height;
    const originalRatio = originalWidth / originalHeight;
    const newRatio = naturalWidth / naturalHeight;

    targetLayer.url = newUrl;
    targetLayer.naturalWidth = naturalWidth;
    targetLayer.naturalHeight = naturalHeight;

    if (mode === 'fitContainer') {
      targetLayer.width = originalWidth;
      targetLayer.height = originalHeight;
      targetLayer.cropSize = {
        x: 0,
        y: 0,
        width: naturalWidth,
        height: naturalHeight,
      };
    } else {
      if (newRatio > originalRatio) {
        const newWidth = originalHeight * newRatio;
        targetLayer.width = newWidth;
        targetLayer.height = originalHeight;
      } else {
        const newHeight = originalWidth / newRatio;
        targetLayer.width = originalWidth;
        targetLayer.height = newHeight;
      }
      targetLayer.cropSize = {
        x: 0,
        y: 0,
        width: naturalWidth,
        height: naturalHeight,
      };
    }

    targetLayer._dirty = util.randomID();

    editor.updateCanvas();
    editor.store.emitControl([targetLayer.id]);

    editor.record({
      type: 'update',
      desc: '替换图片' + targetLayer.id,
    });

    Toast.success('图片替换成功');
    return targetLayer;
  };

  useEffect(() => {
    const di = new DragItemCls();
    let tempPos = null;
    di.on('dragstart', (d, pos, e) => {
      tempPos = { ...pos };
      setItem(d);
      setPosition({ ...pos });
    });

    di.on('dragmove', (d, pos, e) => {
      setPosition({ ...pos });
    });

    di.on('dragend', async (d, pos, e) => {
      setItem(null);
      if (Math.abs(pos.x - tempPos.x) < 3 && Math.abs(pos.y - tempPos.y) < 3) {
        await addItem(d);
        tempPos = null;
        return;
      }
      tempPos = null;

      const offset = $('#h5dsCanvasOuter').offset();
      const { x: appx, y: appy, scaleX, scaleY } = editor.store.app;
      const dropPos = {
        x: (pos.x - offset.left - appx) / scaleX,
        y: (pos.y - offset.top - appy) / scaleY,
      };

      if (d.type === 'image') {
        const targetImageLayer = findImageLayerAtPosition(dropPos.x, dropPos.y);
        if (targetImageLayer) {
          const replaceMode: 'keepRatio' | 'fitContainer' = 'keepRatio';
          const layer = await replaceImageLayer(targetImageLayer, d, replaceMode);
          if (layer) {
            editor.setSelectedElementIds([layer.id]);
            editor.store.emitControl([layer.id]);
          }
          return;
        }
      }

      let layer = null;
      if (d.type === 'image') {
        layer = await addImageItem(d, dropPos);
      } else if (d.type === 'text') {
        layer = await addTextItem(d, dropPos);
      }
      if (layer) {
        editor.setSelectedElementIds([layer.id]);
        editor.store.emitControl([layer.id]);
      }
    });

    return () => {
      di.destroy();
    };
  }, []);

  if (item) {
    switch (item.type) {
      case 'video':
      case 'image':
      case 'lottie':
      case 'sticker':
        return (
          <div
            style={{
              top: position.y,
              left: position.x,
            }}
            className={styles.item}
          >
            <img className={styles.thumb} src={editor.store.setURL(item.urls.thumb)} alt="" />
            <span className={styles.nameTime}>
              <h5 style={{ width: 100 }}>{item.name}</h5>
              {item.type === 'video' && (
                <p>
                  <Time theme="outline" size="14" fill="var(--theme-icon)" />
                  &nbsp;&nbsp;
                  {util.secToTime(item.attrs?.duration || 5, 'mm:ss')}
                </p>
              )}
            </span>
          </div>
        );
      case 'audio':
        return (
          <div
            style={{
              top: position.y,
              left: position.x,
            }}
            className={styles.item}
          >
            <Music theme="outline" size="35" fill="var(--theme-icon)" />
            <span className={styles.nameTime}>
              <h5>{item.name}</h5>
              <p>
                <Time theme="outline" size="14" fill="var(--theme-icon)" />
                &nbsp;&nbsp;
                {util.secToTime(item.attrs?.duration || 5, 'mm:ss')}
              </p>
            </span>
          </div>
        );
      case 'text':
      case 'filter':
      case 'effect':
      case 'transition':
        return (
          <div
            style={{
              top: position.y,
              left: position.x,
            }}
            className={styles.item}
          >
            {item.type === 'text' && <Text theme="outline" size="20" fill="var(--theme-icon)" />}
            {['filter', 'effect', 'transition'].includes(item.type) && (
              <img style={{ height: 30 }} className={styles.thumb} src={editor.store.setURL(item.urls.thumb)} alt="" />
            )}
            <span className={styles.nameTime}>
              <h5>{item.name}</h5>
            </span>
          </div>
        );
      default:
        return null;
    }
  } else {
    return null;
  }
}
