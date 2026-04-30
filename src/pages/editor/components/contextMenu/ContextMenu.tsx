import { editor } from '@stores/editor';
import { theme } from '@theme';
import { observer } from 'mobx-react';
import React, { useEffect, useState } from 'react';
import { Menu, Item, Separator, Submenu, useContextMenu } from 'react-contexify';
import 'react-contexify/dist/ReactContexify.css';
import styles from './styles.module.less';
import { util } from '@utils/index';
import { Toast, Modal, Button, Upload, Radio, Input, Checkbox } from '@douyinfe/semi-ui';
import { GroupLayer, ImageLayer, TextLayer, BaseLayer } from '@pages/editor/core/types/data';
import { getUploadBeforeData } from '@pages/editor/tools/uploadBeforeData';
import { server } from '@pages/editor/server';

export interface IProps {}

type ReplaceMode = 'keepRatio' | 'fitContainer';

function ContextMenu(props: IProps) {
  const MENU_ID = 'context_menus';
  const { show } = useContextMenu({
    id: MENU_ID,
  });

  const [replaceImageVisible, setReplaceImageVisible] = useState(false);
  const [replaceMode, setReplaceMode] = useState<ReplaceMode>('keepRatio');
  const [selectedImageFile, setSelectedImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string>('');

  const [findReplaceVisible, setFindReplaceVisible] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [matchCase, setMatchCase] = useState(false);
  const [matchWholeWord, setMatchWholeWord] = useState(false);

  const [contextMenuLayers, setContextMenuLayers] = useState<BaseLayer[]>([]);

  useEffect(() => {
    editor.showContextMenu = (event: any, props: Record<string, any>) => {
      console.log('ee', event, props);
      setContextMenuLayers(props.layers || []);
      show({
        event,
        props,
      });
    };
  }, []);

  const getSelectedImageLayer = (): ImageLayer | null => {
    const layers = contextMenuLayers.length > 0 ? contextMenuLayers : editor.getElementDataByIds([...editor.selectedElementIds]);
    if (layers.length === 1 && layers[0].type === 'image') {
      return layers[0] as ImageLayer;
    }
    return null;
  };

  const replaceImage = async () => {
    const imageLayer = getSelectedImageLayer();
    if (!imageLayer) {
      Toast.error('请选择一个图片元素');
      return;
    }

    if (!selectedImageFile && !imagePreview) {
      Toast.error('请选择要替换的图片');
      return;
    }

    try {
      let newImageUrl = imagePreview;
      let naturalWidth = 0;
      let naturalHeight = 0;

      if (selectedImageFile) {
        const uploadBeforeData = await getUploadBeforeData(
          selectedImageFile,
          true,
          server.uploadBase64,
        );
        if (uploadBeforeData && uploadBeforeData.urls) {
          newImageUrl = uploadBeforeData.urls.url;
          naturalWidth = uploadBeforeData.attrs?.naturalWidth || uploadBeforeData.attrs?.width || 0;
          naturalHeight = uploadBeforeData.attrs?.naturalHeight || uploadBeforeData.attrs?.height || 0;
        }
      }

      if (!naturalWidth || !naturalHeight) {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        await new Promise((resolve, reject) => {
          img.onload = resolve;
          img.onerror = reject;
          img.src = newImageUrl;
        });
        naturalWidth = img.naturalWidth || img.width;
        naturalHeight = img.naturalHeight || img.height;
      }

      const originalWidth = imageLayer.width;
      const originalHeight = imageLayer.height;
      const originalRatio = originalWidth / originalHeight;
      const newRatio = naturalWidth / naturalHeight;

      imageLayer.url = newImageUrl;
      imageLayer.naturalWidth = naturalWidth;
      imageLayer.naturalHeight = naturalHeight;

      if (replaceMode === 'fitContainer') {
        imageLayer.width = originalWidth;
        imageLayer.height = originalHeight;
        imageLayer.cropSize = {
          x: 0,
          y: 0,
          width: naturalWidth,
          height: naturalHeight,
        };
      } else {
        if (newRatio > originalRatio) {
          const newWidth = originalHeight * newRatio;
          imageLayer.width = newWidth;
          imageLayer.height = originalHeight;
        } else {
          const newHeight = originalWidth / newRatio;
          imageLayer.width = originalWidth;
          imageLayer.height = newHeight;
        }
        imageLayer.cropSize = {
          x: 0,
          y: 0,
          width: naturalWidth,
          height: naturalHeight,
        };
      }

      imageLayer._dirty = util.randomID();

      editor.updateCanvas();
      editor.store.emitControl([imageLayer.id]);

      editor.record({
        type: 'update',
        desc: '替换图片' + imageLayer.id,
      });

      Toast.success('图片替换成功');
      setReplaceImageVisible(false);
      setSelectedImageFile(null);
      setImagePreview('');
    } catch (error) {
      console.error('替换图片失败:', error);
      Toast.error('替换图片失败');
    }
  };

  const findReplaceText = () => {
    if (!findText) {
      Toast.warning('请输入要查找的文字');
      return;
    }

    if (!editor.pageData || !editor.pageData.layers) {
      Toast.info('没有找到文字元素');
      return;
    }

    const textLayers: TextLayer[] = [];
    const findAllLayers = (layers: BaseLayer[]) => {
      if (!layers || !Array.isArray(layers)) return;
      layers.forEach(layer => {
        if (!layer) return;
        if (layer.type === 'text') {
          textLayers.push(layer as TextLayer);
        }
        if ((layer as GroupLayer).childs) {
          findAllLayers((layer as GroupLayer).childs);
        }
      });
    };
    findAllLayers(editor.pageData.layers);

    console.log('查找文字元素，找到数量:', textLayers.length, '查找内容:', findText);
    textLayers.forEach((layer, index) => {
      console.log(`文字元素 ${index}:`, layer.text);
    });

    if (textLayers.length === 0) {
      Toast.info('没有找到文字元素');
      return;
    }

    let replaceCount = 0;
    const flags = matchCase ? 'g' : 'gi';
    const searchPattern = matchWholeWord ? `\\b${findText}\\b` : findText;
    const regex = new RegExp(searchPattern, flags);

    textLayers.forEach(layer => {
      if (layer.text) {
        if (regex.test(layer.text)) {
          layer.text = layer.text.replace(regex, replaceText);
          layer._dirty = util.randomID();
          replaceCount++;
        }
      }
    });

    if (replaceCount > 0) {
      editor.updateCanvas();
      editor.record({
        type: 'update',
        desc: '批量替换文字',
      });
      Toast.success(`已替换 ${replaceCount} 处文字`);
    } else {
      Toast.info('没有找到匹配的文字');
    }

    setFindReplaceVisible(false);
  };

  const handleItemClick = ({ id, event, props }: any) => {
    const ids = props.layers.map(d => d.id) || [];
    switch (id) {
      case 'cut':
        editor.cutElement(ids);
        break;
      case 'copy':
        editor.copyElement(ids);
        break;
      case 'lock':
        {
          props.layers.forEach((elementData: BaseLayer) => {
            elementData._lock = !elementData._lock;
          });
          editor.updateCanvas();
        }
        break;
      case 'hide':
        {
          props.layers.forEach((elementData: BaseLayer) => {
            elementData._hide = !elementData._hide;
          });
          editor.updateCanvas();
        }
        break;
      case 'up1':
        editor.upOneElement(ids);
        break;
      case 'down1':
        editor.downOneElement(ids);
        break;
      case 'moveTop':
        editor.moveTopElement(ids);
        break;
      case 'ungroup':
        {
          const elementData = editor.getElementData();
          const ids = editor.store.unGroupData(elementData.id);
          editor.setSelectedElementIds([ids[0]]);
          editor.store.emitControl([ids[0]]);
          editor.updateCanvasKey = util.createID();
        }
        break;
      case 'group':
        {
          const g = editor.store.groupData([...editor.selectedElementIds]);
          editor.setSelectedElementIds([g.id]);
          editor.store.emitControl([g.id]);
        }
        break;
      case 'moveBottom':
        editor.moveBottomElement(ids);
        break;
      case 'clearCopyTempData':
        {
          editor.copyTempData = null;
          (window as any).clipboardData = null;
          Toast.info('清理成功');
        }
        break;
      case 'replaceImage':
        {
          const imageLayer = getSelectedImageLayer();
          if (imageLayer) {
            setReplaceImageVisible(true);
          } else {
            Toast.warning('请选择一个图片元素进行替换');
          }
        }
        break;
      case 'findReplace':
        setFindReplaceVisible(true);
        break;
    }
  };

  let group = null;
  let ungroup = null;
  let replaceImageItem = null;

  const selectedLayers = editor.getElementDataByIds([...editor.selectedElementIds]);
  const layersForMenu = selectedLayers.length > 0 ? selectedLayers : contextMenuLayers;

  if (layersForMenu.length > 1) {
    group = {
      id: 'group',
      name: '组合',
      extra: 'Ctrl + G',
    };
  } else if (layersForMenu.length === 1) {
    const layer = layersForMenu[0];
    if (layer.type === 'group') {
      ungroup = {
        id: 'ungroup',
        name: '解除组合',
        extra: 'Ctrl + Shift + G',
      };
    }
    if (layer.type === 'image') {
      replaceImageItem = {
        id: 'replaceImage',
        name: '替换图片',
        extra: '',
      };
    }
  }

  const menus = [
    {
      id: 'up1',
      name: '上移一层',
      extra: 'Ctrl + ]',
    },
    {
      id: 'down1',
      name: '下移一层',
      extra: 'Ctrl + [',
    },
    {
      id: 'moveTop',
      name: '移到顶层',
      extra: 'Ctrl + Shift + ]',
    },
    {
      id: 'moveBottom',
      name: '移到底层',
      extra: 'Ctrl + Shift + [',
    },
    {
      id: 'sp1',
      name: 'Separator',
    },
    group,
    ungroup,
    replaceImageItem,
    {
      id: 'findReplace',
      name: '查找/替换',
      extra: '',
    },
    {
      id: 'sp2',
      name: 'Separator',
    },
    {
      id: 'cut',
      name: '剪切',
      extra: 'Ctrl + X',
    },
    {
      id: 'copy',
      name: '复制',
      extra: 'Ctrl + C',
    },
    {
      id: 'lock',
      name: '锁定/解锁',
      extra: '',
    },
    {
      id: 'hide',
      name: '可见/隐藏',
      extra: '',
    },
    {
      id: 'clearCopyTempData',
      name: '清理剪切板',
    },
  ].filter(d => d);

  editor.themeUpdateKey;

  const imageLayer = getSelectedImageLayer();

  return (
    <>
      <Menu id={MENU_ID} theme={theme.getTheme()}>
        {menus.map(d => {
          if (d.name === 'Separator') {
            return <Separator key={d.id} />;
          }
          return (
            <Item id={d.id} key={d.id} onClick={handleItemClick}>
              <div className={styles.item}>
                <span>{d.name}</span>
                <i>{d.extra}</i>
              </div>
            </Item>
          );
        })}
      </Menu>

      <Modal
        title="替换图片"
        visible={replaceImageVisible}
        onOk={replaceImage}
        onCancel={() => {
          setReplaceImageVisible(false);
          setSelectedImageFile(null);
          setImagePreview('');
        }}
        okText="确认替换"
        cancelText="取消"
        width={500}
      >
        <div style={{ padding: '10px 0' }}>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>选择新图片</label>
            <Upload
              action=""
              uploadTrigger="custom"
              showUploadList={false}
              beforeUpload={(file) => {
                setSelectedImageFile(file as File);
                const reader = new FileReader();
                reader.onload = (e) => {
                  setImagePreview(e.target?.result as string);
                };
                reader.readAsDataURL(file as File);
                return false;
              }}
            >
              <Button icon={<span>📁</span>}>选择图片文件</Button>
            </Upload>
          </div>

          {imagePreview && (
            <div style={{ marginBottom: 16, textAlign: 'center' }}>
              <img
                src={imagePreview}
                alt="预览"
                style={{ maxWidth: '100%', maxHeight: 200, border: '1px solid #e8e8e8', borderRadius: 4 }}
              />
            </div>
          )}

          {imageLayer && (
            <div style={{ marginBottom: 16, padding: 12, background: '#f5f5f5', borderRadius: 4 }}>
              <div style={{ marginBottom: 8, fontWeight: 500 }}>原图片信息：</div>
              <div>尺寸：{imageLayer.width} × {imageLayer.height}</div>
            </div>
          )}

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>替换模式</label>
            <RadioGroup
              value={replaceMode}
              onChange={(e) => setReplaceMode(e.target.value as ReplaceMode)}
            >
              <Radio value="keepRatio">保持宽高比</Radio>
              <Radio value="fitContainer">适应容器</Radio>
            </RadioGroup>
            <div style={{ marginTop: 8, fontSize: 12, color: '#666' }}>
              {replaceMode === 'keepRatio'
                ? '保持新图片的原始宽高比，可能会超出原容器'
                : '拉伸或压缩图片以适应原容器尺寸'}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        title="查找/替换文字"
        visible={findReplaceVisible}
        onOk={findReplaceText}
        onCancel={() => setFindReplaceVisible(false)}
        okText="全部替换"
        cancelText="取消"
        width={500}
      >
        <div style={{ padding: '10px 0' }}>
          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>查找内容</label>
            <Input
              placeholder="输入要查找的文字"
              value={findText}
              onChange={(value) => setFindText(value)}
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', marginBottom: 8, fontWeight: 500 }}>替换为</label>
            <Input
              placeholder="输入替换后的文字"
              value={replaceText}
              onChange={(value) => setReplaceText(value)}
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <Checkbox checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)}>
              区分大小写
            </Checkbox>
            <Checkbox
              checked={matchWholeWord}
              onChange={(e) => setMatchWholeWord(e.target.checked)}
              style={{ marginLeft: 16 }}
            >
              全字匹配
            </Checkbox>
          </div>

          <div style={{ fontSize: 12, color: '#666', padding: 12, background: '#f5f5f5', borderRadius: 4 }}>
            提示：此操作将替换所有文字元素中匹配的内容。
          </div>
        </div>
      </Modal>
    </>
  );
}

function RadioGroup(props: {
  value: string;
  onChange: (e: any) => void;
  children: React.ReactNode;
}) {
  return <Radio.Group {...props} />;
}

export default observer(ContextMenu);
