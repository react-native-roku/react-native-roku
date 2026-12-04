import { FIELDS } from "./node";
import type { PlacedElement as Element } from "./placements";

// Only a colliding ID needs an ordering index. Ancestors index the duplicate
// members below them, so moving an unrelated subtree never walks a family.
type Family = Set<Element>;
interface Member {
  family: Family;
  path: Element[];
}
export class DuplicateIDs {
  private members = new WeakMap<Element, Member>();
  private descendants = new WeakMap<Element, Set<Element>>();
  private pending = new Set<Family>();

  private join(node: Element, family: Family) {
    const member = this.members.get(node);
    if (member) {
      if (member.family === family) return;
      this.pending.delete(member.family);
      for (const other of member.family) {
        this.members.get(other)!.family = family;
        family.add(other);
      }
    } else {
      family.add(node);
      this.members.set(node, { family, path: [] });
    }
  }
  collision(node: Element, owner: Element) {
    const family = this.members.get(owner)?.family ?? new Set<Element>();
    this.join(owner, family);
    this.join(node, family);
    this.pending.add(family);
  }
  private unlink(node: Element, member: Member) {
    for (const ancestor of member.path) {
      const below = this.descendants.get(ancestor)!;
      below.delete(node);
      if (!below.size) this.descendants.delete(ancestor);
    }
    member.path.length = 0;
  }
  release(node: Element) {
    const member = this.members.get(node);
    if (!member) return;
    this.unlink(node, member);
    member.family.delete(node);
    this.pending.add(member.family);
    this.members.delete(node);
  }
  moved(branches: ReadonlySet<Element>) {
    for (const branch of branches) {
      const members = this.descendants.get(branch);
      if (members) for (const node of members) this.pending.add(this.members.get(node)!.family);
    }
  }
  resolve(owners: Map<string, Element>, removed: Set<string>) {
    for (const family of this.pending) {
      this.pending.delete(family);
      const ordered = Array.from(family, (node) => {
        const key: number[] = [];
        const member = this.members.get(node)!;
        this.unlink(node, member);
        for (let at: Element | undefined = node; at; at = at.parent) {
          member.path.push(at);
          let below = this.descendants.get(at);
          if (!below) this.descendants.set(at, (below = new Set()));
          below.add(node);
          if (at.parent) key.push(at.parent.children.indexOf(at));
        }
        if (node.placementID !== undefined && owners.get(node.placementID) === node)
          owners.delete(node.placementID);
        return { node, key: key.reverse() };
      });
      ordered.sort((a, b) => {
        for (let i = 0; i < Math.min(a.key.length, b.key.length); i++)
          if (a.key[i] !== b.key[i]) return a.key[i] - b.key[i];
        return a.key.length - b.key.length;
      });
      for (const { node } of ordered) {
        const id = node.props.layout!.id!;
        let key = id;
        if (owners.has(key)) {
          // A previously independent authored ID can collide with an alias
          // when a sibling retires. Resolve the joined family in tree order.
          const other = owners.get(key)!;
          if (!family.has(other)) this.collision(other, node);
          const old = node.publishedPlacement?.id;
          if (
            old !== undefined &&
            old !== id &&
            node.publishedPlacement?.reservedFor === id &&
            !owners.has(old)
          )
            key = old;
          else {
            let n = 2;
            do {
              key = id + "~" + n++;
              const occupant = owners.get(key);
              if (occupant && !family.has(occupant)) this.collision(occupant, node);
            } while (owners.has(key));
          }
        }
        owners.set(key, node);
        removed.delete(key);
        if (node.placementID !== key) {
          node.placementID = key;
          node.scene.mark(node, FIELDS);
        }
      }
      if (family.size === 1) {
        const node = ordered[0].node;
        this.unlink(node, this.members.get(node)!);
        this.members.delete(node);
      }
    }
  }
}
