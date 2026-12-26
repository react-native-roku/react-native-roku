import { expect, it, vi } from "vitest";
import { multipartBody, PortableFormData } from "./formData";

it("retains repeated text fields and React Native file descriptors in order", () => {
  const form = new PortableFormData();
  const file = { uri: "file:///test", name: "a/b c.png", type: "image/png" };
  form.append("tag", "first");
  form.append("photo", file);
  form.append("tag", "last");
  expect(form.getAll("tag")).toEqual(["first", "last"]);
  expect(form.getAll("photo")).toEqual([file]);
  expect(form.getAll("absent")).toEqual([]);
  const parts = form.getParts();
  expect(parts.map((part) => part.fieldName)).toEqual(["tag", "photo", "tag"]);
  expect(parts[1]).toEqual({
    ...file,
    fieldName: "photo",
    headers: {
      "content-disposition": 'form-data; name="photo"; filename="a_b%20c.png"',
      "content-type": "image/png",
    },
  });
  parts[0].headers["content-disposition"] = "changed";
  expect(form.getParts()[0].headers["content-disposition"]).toBe('form-data; name="tag"');
});

it("copies file metadata without letting it replace generated part fields", () => {
  const form = new PortableFormData();
  const file = { uri: "file:///test", size: 17, fieldName: "other", headers: {} };
  form.append("photo", file);
  expect(form.getParts()[0]).toStrictEqual({
    uri: file.uri,
    size: 17,
    fieldName: "photo",
    headers: { "content-disposition": 'form-data; name="photo"' },
  });
  expect(form.getAll("photo")[0]).toBe(file);
  expect(() => multipartBody(form, null)).toThrow(/C22_FETCH_BODY.*file uploads/);
});

it("keeps original form entries while sending valid Unicode in names and values", () => {
  const form = new PortableFormData();
  const key = "tag\ud800";
  const value = "🙂\udfff";
  form.append(key, value);
  expect(form.getAll(key)).toEqual([value]);
  expect(multipartBody(form, "multipart/form-data; boundary=test").body).toBe(
    '--test\r\nContent-Disposition: form-data; name="tag\ufffd"\r\n\r\n🙂\ufffd\r\n--test--\r\n',
  );
});

it("reports unsupported uploads even when a file name has an unmatched surrogate", () => {
  const form = new PortableFormData();
  form.append("photo", { uri: "file:///test", name: "🙂\ud800_\udfff.png" });
  expect(form.getParts()[0].headers["content-disposition"]).toBe(
    'form-data; name="photo"; filename="%F0%9F%99%82%EF%BF%BD_%EF%BF%BD.png"',
  );
  expect(() => multipartBody(form, null)).toThrow(/C22_FETCH_BODY.*file uploads/);
});

it("escapes quotes and line breaks in names and normalizes text line endings", () => {
  const form = new PortableFormData();
  form.append('name"\r\nnext', "a\rb\nc\r\nd");
  form.append("count", 0);
  expect(multipartBody(form, 'multipart/form-data; boundary="test"').body).toBe(
    '--test\r\nContent-Disposition: form-data; name="name%22%0D%0Anext"\r\n\r\n' +
      "a\r\nb\r\nc\r\nd\r\n" +
      '--test\r\nContent-Disposition: form-data; name="count"\r\n\r\n0\r\n--test--\r\n',
  );
});

it("recognizes a delimiter only at the beginning of a line", () => {
  const form = new PortableFormData();
  const type = "multipart/form-data; boundary=part";
  form.append("tag", "a--part");
  expect(multipartBody(form, type).body).toContain("\r\na--part\r\n--part--\r\n");
  form.append("tag", "a\n--part");
  expect(() => multipartBody(form, type)).toThrow("C22_FETCH_BODY");
});

it("does not let a field become a boundary, even with a constant random source", () => {
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  try {
    const form = new PortableFormData();
    const empty = multipartBody(form, null);
    const boundary = empty.contentType.split("boundary=")[1];
    expect(empty.body).toBe(`--${boundary}--\r\n`);
    form.append("field", "--" + boundary);
    expect(multipartBody(form, null).contentType).not.toBe(empty.contentType);
    expect(() => multipartBody(form, empty.contentType)).toThrow("C22_FETCH_BODY");
  } finally {
    random.mockRestore();
  }
});
