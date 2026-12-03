import { describe, expect, it, vi } from "vitest";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Sprite, SpriteMaterial } from "three";

import { disposeObject3D } from "../src/features/floorplan/components/scene-3d";

function tracked<T extends { dispose(): void }>(resource: T): T {
  resource.dispose = vi.fn(resource.dispose.bind(resource));
  return resource;
}

describe("disposeObject3D", () => {
  it("releases material arrays, shared resources and nested children exactly once", () => {
    // 回归：墙体用材质数组，早期实现直接 `material.dispose()` 在第一堵墙抛
    // TypeError 并中断 traverse，后面所有 mesh 的几何都漏在显存里。
    const face = tracked(new MeshStandardMaterial());
    const end = tracked(new MeshStandardMaterial());
    const wallGeometry = tracked(new BoxGeometry(1, 1, 1));
    const postGeometry = tracked(new BoxGeometry(0.1, 1, 0.1));
    const postMaterial = tracked(new MeshStandardMaterial());
    const spriteMaterial = tracked(new SpriteMaterial());
    const spriteScale = tracked({ dispose: vi.fn() }); // 贴图等子资源不在遍历范围内，不应被误释放

    const root = new Group();
    const wall = new Mesh(wallGeometry, [end, end, face, face, end, end]);
    wall.castShadow = true;
    root.add(wall);
    const nested = new Group();
    const post = new Mesh(postGeometry, postMaterial);
    const twin = new Mesh(postGeometry, postMaterial); // 共享同一份几何与材质
    const sprite = new Sprite(spriteMaterial);
    nested.add(post, twin, sprite);
    root.add(nested);

    expect(() => disposeObject3D(root)).not.toThrow();

    expect(wallGeometry.dispose).toHaveBeenCalledTimes(1);
    // 两个 mesh 共享同一份几何与材质：去重后只释放一次
    expect(postGeometry.dispose).toHaveBeenCalledTimes(1);
    expect(postMaterial.dispose).toHaveBeenCalledTimes(1);
    expect(face.dispose).toHaveBeenCalledTimes(1);
    expect(end.dispose).toHaveBeenCalledTimes(1);
    expect(spriteMaterial.dispose).toHaveBeenCalledTimes(1);
    expect(spriteScale.dispose).not.toHaveBeenCalled();
  });

  it("does not throw on the exact wall shape that broke the old inline dispose", () => {
    const group = new Group();
    const material = new MeshStandardMaterial();
    for (let i = 0; i < 3; i += 1) {
      group.add(new Mesh(tracked(new BoxGeometry(2, 1, 0.1)), [material, material, material, material, material, material]));
    }
    const face = tracked(material);
    expect(() => disposeObject3D(group)).not.toThrow();
    expect(face.dispose).toHaveBeenCalledTimes(1);
    group.children.forEach((child) => {
      expect((child as Mesh).geometry.dispose).toHaveBeenCalledTimes(1);
    });
  });

  it("is a no-op for an empty subtree", () => {
    expect(() => disposeObject3D(new Group())).not.toThrow();
  });
});
