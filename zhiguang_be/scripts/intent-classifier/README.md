# 意图分类模型（右侧「小马知识库」对话框）

用于判断用户在对话框里的一句话属于哪一类：

| 标签 | 含义 | 路由行为 |
| --- | --- | --- |
| `RESUME_PDF` | 要求生成 / 制作 / 导出 / 修改一份简历 PDF | 进入 AgentOS `resume-builder` workflow |
| `KNOWLEDGE_QA` | 技术知识、知识库内容、简历写作方法等问答 | 走知光 RAG |
| `CANCEL_RESUME` | 取消 / 放弃当前简历任务 | 当前版本仅用于评测，pending 会话的取消仍走原规则 |
| `OTHER` | 问候、闲聊、其他无关动作 | 走知光 RAG（通常直答或未命中提示） |

## 目录

- `data/labels.md` 标签定义与标注边界
- `data/dataset.jsonl` 全量标注数据
- `prepare_data.py` 分层切分 train / val / test
- `train.py` 微调 `BAAI/bge-small-zh-v1.5` 分类头
- `evaluate.py` 指标与阈值评估
- `export_onnx.py` 导出固定长度 FP32 / INT8 ONNX
- `predict.py` Python 侧推理抽查

## 训练环境

本机 Windows 使用 Anaconda base Python（3.13）已有 torch / transformers，
额外需要 `onnx`、`onnxruntime`。ModelScope / HF-Mirror 均可下载
`BAAI/bge-small-zh-v1.5`，生产服务器不需要训练环境。

## 步骤

```bash
# 1. 生成/更新数据
python build_dataset.py
python prepare_data.py

# 2. 下载基座模型（HF 不通时使用 hf-mirror.com 或 modelscope）
#    放到 .tmp/bge-small-zh-v1.5/

# 3. 微调
python train.py --base-model .tmp/bge-small-zh-v1.5 --output-dir .tmp/intent-model

# 4. 评估
python evaluate.py --model-dir .tmp/intent-model/best --split data/test.jsonl

# 5. 导出 ONNX（含 INT8 量化与对拍）
python export_onnx.py --model-dir .tmp/intent-model/best --output-dir ../../models/intent-classifier/v1
```

## 产物

`zhiguang_be/models/intent-classifier/v1/`：

- `model.int8.onnx` 后端 Java ONNX Runtime 实际加载的文件
- `model.fp32.onnx` 对拍用 FP32 文件
- `tokenizer.json` 与模型同版本的 tokenizer
- `labels.json` 标签顺序（与模型 logits 下标一致）
- `metrics.json` 测试集指标与阈值信息

## 训练数据说明

基础语料来自真实全局问答日志（已剔除个人信息类内容）加合成同义问法，
覆盖 `resume_pdf` / `knowledge_qa` / `cancel_resume` / `other` 四类，
并专门加入「简历怎么写」「取消关注」「生成学习计划」等困难负例。
原始真实日志不直接提交仓库。
