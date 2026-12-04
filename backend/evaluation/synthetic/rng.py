"""Named random streams (spec §13.1).

Every concern draws from its own stream, seeded from the run seed, the company
code and the stream name. Adding a draw to one stream never shifts another, so
a change in, for example, payment behaviour does not move every sales invoice.

`random.Random` seeded with a string hashes it with SHA-512 (seed version 2),
which does not depend on PYTHONHASHSEED. Only the standard library is used:
NumPy generators change between versions.
"""

import random


class RandomStreams:
    def __init__(self, seed: int):
        if isinstance(seed, bool) or not isinstance(seed, int):
            raise TypeError("seed must be an int")
        self.seed = seed
        self._streams: dict[tuple[str, str], random.Random] = {}

    def stream(self, company: str, name: str) -> random.Random:
        """The stream for `name` in `company` (a dataset code such as "A")."""
        key = (company, name)
        if key not in self._streams:
            self._streams[key] = random.Random(f"{self.seed}:{company}:{name}")
        return self._streams[key]
