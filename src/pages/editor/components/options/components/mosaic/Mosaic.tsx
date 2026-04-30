import styles from './styles.module.less';
import Item from '../item';
import SliderInput from '../slider-input';
import { useReducer } from 'react';
import { observer } from 'mobx-react';
import { editor } from '@stores/editor';
import { ImageLayer } from '@pages/editor/core/types/data';
import { Button, Radio, RadioGroup, Tooltip } from '@douyinfe/semi-ui';
import { Mosaic, Erase } from '@icon-park/react';

export interface IProps {}

function MosaicTool(props: IProps) {
  const [, forceUpdate] = useReducer(x => x + 1, 0);
  const elementData = editor.getElementData() as ImageLayer;

  if (!elementData.mosaicPaths) {
    elementData.mosaicPaths = [];
  }
  if (!elementData.mosaicBrushSize) {
    elementData.mosaicBrushSize = 20;
  }
  if (!elementData.mosaicBlockSize) {
    elementData.mosaicBlockSize = 10;
  }

  const toggleMosaic = () => {
    const newActive = !editor.mosaicToolActive;
    editor.setMosaicToolActive(newActive);
    elementData._dirty = elementData._dirty + '1';
    editor.updateCanvas();
    forceUpdate();
  };

  const clearAllMosaic = () => {
    elementData.mosaicPaths = [];
    elementData._dirty = elementData._dirty + '1';
    editor.updateCanvas();
    editor.record({
      type: 'update',
      desc: '清除所有马赛克',
    });
    forceUpdate();
  };

  const isSelectedImage = editor.selectedElementIds.length === 1 && elementData.type === 'image';

  if (!isSelectedImage) {
    return null;
  }

  return (
    <Item title="马赛克工具">
      <div className={styles.mosaic}>
        <div className={styles['mosaic-tools']}>
          <Tooltip content={editor.mosaicToolActive ? '关闭马赛克工具' : '开启马赛克工具'}>
            <Button
              theme={editor.mosaicToolActive ? 'solid' : 'light'}
              type={editor.mosaicToolActive ? 'primary' : 'tertiary'}
              icon={<Mosaic theme="outline" size="20" fill="var(--theme-icon)" />}
              onClick={toggleMosaic}
            >
              {editor.mosaicToolActive ? '马赛克中' : '马赛克工具'}
            </Button>
          </Tooltip>
          {elementData.mosaicPaths && elementData.mosaicPaths.length > 0 && (
            <Button theme="light" type="danger" onClick={clearAllMosaic}>
              清除全部
            </Button>
          )}
        </div>

        {editor.mosaicToolActive && (
          <>
            <div className={styles['mosaic-mode']}>
              <RadioGroup
                type="button"
                value={editor.mosaicEraseMode ? 'erase' : 'draw'}
                onChange={(e: any) => {
                  editor.setMosaicEraseMode(e.target.value === 'erase');
                  forceUpdate();
                }}
              >
                <Radio value="draw">
                  <Mosaic theme="outline" size="16" fill="var(--theme-icon)" />
                  &nbsp;绘制
                </Radio>
                <Radio value="erase">
                  <Erase theme="outline" size="16" fill="var(--theme-icon)" />
                  &nbsp;擦除
                </Radio>
              </RadioGroup>
            </div>

            <Item title="画笔大小" style={{ marginBottom: 8 }}>
              <SliderInput
                step={1}
                min={5}
                max={100}
                value={elementData.mosaicBrushSize}
                onChange={v => {
                  elementData.mosaicBrushSize = v;
                  forceUpdate();
                }}
              />
            </Item>

            <Item title="马赛克强度（块大小）" style={{ marginBottom: 8 }}>
              <SliderInput
                step={1}
                min={2}
                max={50}
                value={elementData.mosaicBlockSize}
                onChange={v => {
                  elementData.mosaicBlockSize = v;
                  forceUpdate();
                }}
              />
            </Item>

            <div className={styles['mosaic-info']}>
              提示：开启马赛克工具后，在图片上拖动鼠标即可涂抹马赛克。
              {editor.mosaicEraseMode ? '当前为擦除模式，可以还原已打马赛克的区域。' : ''}
            </div>
          </>
        )}
      </div>
    </Item>
  );
}

export default observer(MosaicTool);
