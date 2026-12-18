// Tiny ONNX graphs written byte by byte, for tests only. They let the media-check tests run real
// onnxruntime inference (session load, input/output checks, tensor layout, sigmoid, threshold)
// without the 87 MB weights. They are NOT the DeepfakeDet model and say nothing about its accuracy.
// No model file is stored in Git: the bytes are generated when a test needs them.

type Bytes = number[];

function varint(n: number): Bytes {
  const out: Bytes = [];
  let v = BigInt(n);
  if (v < 0n) v = (1n << 64n) + v; // two's complement for int64 fields
  do {
    let b = Number(v & 0x7fn);
    v >>= 7n;
    if (v > 0n) b |= 0x80;
    out.push(b);
  } while (v > 0n);
  return out;
}
const key = (field: number, wire: number) => varint((field << 3) | wire);
const int = (field: number, n: number): Bytes => [...key(field, 0), ...varint(n)];
const bytes = (field: number, b: Bytes): Bytes => [...key(field, 2), ...varint(b.length), ...b];
const str = (field: number, s: string): Bytes => bytes(field, [...Buffer.from(s, 'utf8')]);
const packedInts = (field: number, ns: number[]): Bytes => bytes(field, ns.flatMap(varint));
const f32 = (v: number): Bytes => { const b = Buffer.alloc(4); b.writeFloatLE(v); return [...b]; };

// onnx.proto field numbers: ModelProto(ir_version 1, opset_import 8, producer_name 2, graph 7),
// GraphProto(node 1, name 2, initializer 5, input 11, output 12), NodeProto(input 1, output 2,
// op_type 4, attribute 5), AttributeProto(name 1, f 2, i 3, ints 8, type 20), TensorProto(dims 1,
// data_type 2, float_data 4, name 8), ValueInfoProto(name 1, type 2), TypeProto(tensor_type 1),
// TypeProto.Tensor(elem_type 1, shape 2), TensorShapeProto(dim 1), Dimension(dim_value 1, dim_param 2).
const FLOAT = 1;
const ATTR_INT = 2;
const ATTR_INTS = 7;

function valueInfo(name: string, dims: Array<number | string>): Bytes {
  const shape = dims.flatMap((d) => bytes(1, typeof d === 'number' ? int(1, d) : str(2, d)));
  const tensorType = [...int(1, FLOAT), ...bytes(2, shape)];
  return [...str(1, name), ...bytes(2, bytes(1, tensorType))];
}
function node(op: string, inputs: string[], outputs: string[], attrs: Bytes[] = []): Bytes {
  return [...inputs.flatMap((i) => str(1, i)), ...outputs.flatMap((o) => str(2, o)), ...str(4, op), ...attrs.flatMap((a) => bytes(5, a))];
}
const attrInts = (name: string, ns: number[]): Bytes => [...str(1, name), ...packedInts(8, ns), ...int(20, ATTR_INTS)];
const attrInt = (name: string, n: number): Bytes => [...str(1, name), ...int(3, n), ...int(20, ATTR_INT)];
function scalar(name: string, v: number): Bytes {
  return [...int(2, FLOAT), ...bytes(4, f32(v)), ...str(8, name)];
}
function model(graph: Bytes): Buffer {
  const opset = [...str(1, ''), ...int(2, 13)];
  return Buffer.from([...int(1, 8), ...str(2, 'claimtrace-test-fixture'), ...bytes(8, opset), ...bytes(7, graph)]);
}

/**
 * Same inputs and outputs as the DeepfakeDet export: pixel_values [N,3,384,384] -> logits [N,1].
 * logits = gain * mean(pixel_values) + bias, so a bright frame gives a high score and a dark frame
 * a low one. Lets a test check the whole decode -> normalise -> run -> sigmoid -> threshold path.
 */
export function meanLogitModel(gain = 2, bias = 0, size = 384): Buffer {
  const graph = [
    ...bytes(1, node('ReduceMean', ['pixel_values'], ['per_channel'], [attrInts('axes', [2, 3]), attrInt('keepdims', 0)])),
    ...bytes(1, node('ReduceMean', ['per_channel'], ['mean'], [attrInts('axes', [1]), attrInt('keepdims', 1)])),
    ...bytes(1, node('Mul', ['mean', 'gain'], ['scaled'])),
    ...bytes(1, node('Add', ['scaled', 'bias'], ['logits'])),
    ...str(2, 'mean_logit_fixture'),
    ...bytes(5, scalar('gain', gain)),
    ...bytes(5, scalar('bias', bias)),
    ...bytes(11, valueInfo('pixel_values', ['batch', 3, size, size])),
    ...bytes(12, valueInfo('logits', ['batch', 1])),
  ];
  return model(graph);
}

/** A multi-logit head (logits [N,3]), like a classifier that is not the pinned single-logit export. Must be refused. */
export function multiLogitModel(size = 384): Buffer {
  const graph = [
    ...bytes(1, node('ReduceMean', ['pixel_values'], ['per_channel'], [attrInts('axes', [3]), attrInt('keepdims', 0)])),
    ...bytes(1, node('ReduceMean', ['per_channel'], ['logits'], [attrInts('axes', [2]), attrInt('keepdims', 0)])),
    ...str(2, 'multi_logit_fixture'),
    ...bytes(11, valueInfo('pixel_values', ['batch', 3, size, size])),
    ...bytes(12, valueInfo('logits', ['batch', 3])),
  ];
  return model(graph);
}
