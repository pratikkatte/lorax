#!/usr/bin/env python3
"""Build a small, deterministic demonstration tree sequence; no biological inference."""
import argparse
from pathlib import Path
import tskit


def generate():
    tables = tskit.TableCollection(sequence_length=1_000_000)
    tables.metadata_schema = tskit.MetadataSchema.permissive_json()
    tables.metadata = {"description": "Synthetic Lorax/UCSC integration fixture, not human inference"}
    for _ in range(8):
        tables.nodes.add_row(flags=tskit.NODE_IS_SAMPLE, time=0)
    for index, left in enumerate(range(0, 1_000_000, 5_000)):
        # Shared sample nodes, changing balanced local genealogies and branch times.
        order = list(range(8))
        shift = index % 8
        order = order[shift:] + order[:shift]
        if index % 3 == 0:
            order[1], order[4] = order[4], order[1]
        level = 1
        while len(order) > 1:
            parents = []
            for i in range(0, len(order), 2):
                parent = tables.nodes.add_row(time=level * 100 + index % 7 * 5)
                for child in order[i:i + 2]:
                    tables.edges.add_row(left=left, right=left + 5_000, parent=parent, child=child)
                parents.append(parent)
            order = parents
            level += 1
    tables.sort()
    return tables.tree_sequence()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    sequence = generate()
    assert sequence.num_samples == 8 and sequence.num_trees == 200
    args.output.parent.mkdir(parents=True, exist_ok=True)
    sequence.dump(args.output)
    print(f"Synthetic fixture: {sequence.num_samples} tips, {sequence.num_trees} trees, {int(sequence.sequence_length)} bp")
