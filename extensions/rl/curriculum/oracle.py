"""Pure clock models. Rows are sampled immediately before and after a rising edge."""

import random
from collections import deque
from itertools import product

from .designs import DESIGNS

RESET = [1, 0, 0, 0]
IDLE = [0, 0, 0, 0]


def wr(addr, value):
    return [0, 2, addr, value]


def rd(addr):
    return [0, 1, addr, 0]


def timer_control():
    # Index 4 is enable edge zero. The two acknowledgements are edges 9 and 16.
    return (
        [RESET, wr(4, 1), wr(8, 3), wr(16, 1), wr(0, 3)]
        + [IDLE] * 8
        + [wr(20, 1)]
        + [IDLE] * 6
        + [wr(20, 1)]
    )


def producer(depth, seed, n=80, robust=False):
    """Generate traffic from offered words, independent of candidate behavior."""
    rng = random.Random(seed)
    occupancy = 0
    pending = None
    tag = 0
    rows = [RESET]
    for cycle in range(n):
        if cycle == 42:
            rows.append(RESET)
            pending = None
            occupancy = 0
            continue
        ready = int(depth + 4 <= cycle < 26 or (cycle >= 26 and rng.randrange(2)))
        if (pending is None or robust) and (cycle < 26 or rng.randrange(3)):
            pending = (
                (tag + seed) % 256 if cycle < 32 else rng.choice([7, 7, tag % 256])
            )
            tag += 1
        rows.append([0, int(pending is not None), pending or 0, ready])
        if ready and occupancy:
            occupancy -= 1
        if pending is not None and occupancy < depth:
            occupancy += 1
            pending = None
    if pending is not None:
        rows.append([0, 1, pending, 1])
    return rows + [[0, 0, 0, 1] for _ in range(depth + 1)]


BITS = (0, 1)
# With prescale and period zero, the first enabled edge is an expiry.
EXPIRY = [IDLE, wr(20, 1), wr(16, 0), wr(8, 3), wr(0, 3), wr(0, 4), RESET]
EXPIRY_SETUP = [RESET, wr(16, 1), wr(0, 3)]


def walking(width):
    mask = (1 << width) - 1
    for i in range(width):
        yield 1 << i
        yield mask ^ (1 << i)


def directed(family):
    """Each segment starts in reset and can follow any legal seeded traffic."""
    rows = []
    if family == "counter":
        rows.append([1, 0, 0, 0, 0])
        for n, en, load, sat in product(range(16), BITS, BITS, BITS):
            rows.extend([[0, 0, 1, 0, n], [0, en, load, sat, 15 - n]])
        for n in range(16):
            rows.extend([[0, 0, 1, 0, n], [1, 1, 1, 1, 15]])
    elif family == "fsm":
        req = [0, 1, 0, 0]
        for prefix in ([], [req], [req, [0, 1, 1, 0]], [[0, 0, 0, 1]]):
            for controls in product(BITS, repeat=4):
                rows.extend([RESET, *prefix, list(controls)])
    elif family in ("buffer", "fifo"):
        depth = 1 if family == "buffer" else 4
        for level, valid, ready in product(range(depth + 1), BITS, BITS):
            rows.append(RESET)
            rows.extend([0, 1, 128 + i, 0] for i in range(level))
            rows.append([0, valid, 255, ready])
            if level == depth and valid and not ready:
                rows.append([0, 1, 255, 1])
            rows.extend([[0, 0, 0, 1]] * depth)
        for level in range(depth + 1):
            rows.append(RESET)
            rows.extend([0, 1, i, 0] for i in range(level))
        rows.append(RESET)
        for word in walking(8):
            rows.extend([[0, 1, word, 0]] * depth)
            rows.extend([[0, 0, 0, 1]] * depth)
    else:
        # Only unmapped or misaligned addresses. Keep a nonzero value to
        # detect an aliased write even if the candidate asserts error.
        rows.extend([RESET, wr(4, 165)])
        addresses = [1, 2, 3, 0x80000004, 0xFFFFFFFF]
        if family == "timer":
            addresses.append(24)
        addresses.extend(1 << i for i in range(4 if family == "bank" else 5, 32))
        for addr in addresses:
            rows.extend([rd(addr), wr(addr, 0xFFFFFFFF)])
            if addr >= 2**31:
                rows.extend([rd(0), rd(4)])
        rows.extend([rd(0), rd(4), rd(8), rd(12)])
        if family == "bank":
            rows.append(wr(0, 1))
            for word in walking(8):
                rows.extend([wr(4, word), rd(4), rd(8)])
        else:
            for bit in range(32):
                rows.extend(
                    [wr(4, 1 << bit), rd(4), wr(8, 0xFFFFFFFF ^ (1 << bit)), rd(8)]
                )
            for event in EXPIRY:
                rows.extend([*EXPIRY_SETUP, event, rd(20)])
    return rows


def vectors(family, seed, private=False):
    rows = legacy_vectors(family, seed, private)
    if private:
        rows += directed(family)
    return rows


def legacy_vectors(family, seed, private=False):
    """Frozen v1 schedules for offline replay and the seeded part of v2."""
    rng = random.Random(seed)
    if family == "counter":
        rows = [
            [1, 1, 1, 0, 9],
            [0, 1, 1, 1, 14],
            [0, 1, 0, 1, 1],
            [0, 1, 0, 1, 0],
            [0, 1, 0, 0, 0],
            [0, 0, 0, 0, 0],
        ]
    elif family == "fsm":
        rows = [
            RESET,
            [0, 1, 1, 0],
            [0, 1, 0, 0],
            [0, 1, 1, 0],
            [0, 1, 0, 0],
            IDLE,
            [0, 0, 0, 1],
            IDLE,
        ]
    elif family in ("fifo", "buffer"):
        return producer(4 if family == "fifo" else 1, seed, 128 if private else 32)
    elif family == "bank":
        rows = [
            RESET,
            wr(0, 0xFFFFFFFF),
            rd(0),
            wr(4, 0xABC),
            rd(4),
            rd(8),
            wr(8, 0),
            rd(8),
            rd(12),
            wr(12, 0),
            wr(12, 1),
            rd(12),
            rd(16),
            wr(5, 2),
            rd(4),
        ]
    else:
        rows = timer_control() + [
            rd(20),
            wr(0, 4),
            rd(0),
            rd(4),
            rd(8),
            rd(16),
            RESET,
            wr(0, 1),
            IDLE,
            rd(0),
            wr(16, 1),
            wr(20, 1),
            rd(20),
            wr(8, 3),
            wr(0, 3),
            wr(8, 1),
            rd(8),
            wr(12, 8),
            rd(12),
            wr(0, 7),
            rd(0),
            rd(20),
            wr(0, 1),
            IDLE,
            RESET,
            rd(24),
            rd(2),
        ]
    if private:
        if family == "timer":
            for scale, period in [
                (0, 0),
                (2, 0),
                (0, 3),
                (1, 4),
                (3, 2),
                (rng.randrange(5), rng.randrange(6)),
            ]:
                rows.extend([RESET, wr(4, scale), wr(8, period), wr(16, 1), wr(0, 3)])
                rows.extend([rd(12)] * ((scale + 1) * (period + 1) - 1))
                rows.extend([wr(20, 1), rd(20), wr(0, 0), rd(20), wr(0, 4), rd(20)])
        for _ in range(96):
            if family in ("bank", "timer"):
                rows.append(
                    [
                        int(rng.randrange(19) == 0),
                        rng.randrange(3),
                        rng.choice([0, 4, 8, 12, 16, 20, 24, 3, 0x100]),
                        rng.getrandbits(32),
                    ]
                )
            else:
                rows.append(
                    [
                        rng.randrange(1 << width)
                        for width in DESIGNS[family].inputs.values()
                    ]
                )
    return rows


def valid_rows(family, rows, robust=False):
    widths = DESIGNS[family].inputs.values()
    if not isinstance(rows, list) or not 1 <= len(rows) <= 512:
        return False
    for row in rows:
        if (
            not isinstance(row, list)
            or len(row) != len(widths)
            or not all(type(v) is int and 0 <= v < 1 << w for v, w in zip(row, widths))
        ):
            return False
        if family in ("bank", "timer") and row[1] == 3:
            return False
    if not rows[0][0]:
        return False
    if family in ("fifo", "buffer") and not robust:
        pending = None
        for row, expected in zip(rows, model(family, rows)):
            rst, valid, data, _ = row
            if not rst and pending is not None and (not valid or data != pending):
                return False
            pending = data if not rst and valid and not expected["accept"] else None
    return True


def model(family, rows):
    queue = deque()
    count = state = ctrl = data = pending = irq_en = prescale = period = phase = 0
    for row in rows:
        rst = row[0]
        if family == "counter":
            _, en, load, sat, value = row
            if rst:
                count = 0
            elif load:
                count = value
            elif en:
                count = min(count + 1, 15) if sat else (count + 1) % 16
            yield {"count": count}
        elif family == "fsm":
            _, req, done, inject = row
            state = (
                0 if rst else 3 if inject else [int(req), 1 + done, 2 * req, 0][state]
            )
            yield {"state": state, "ack": int(state == 2)}
        elif family in ("buffer", "fifo"):
            _, valid, word, ready = row
            depth = 1 if family == "buffer" else 4
            if rst:
                queue.clear()
            present = bool(queue)
            head = queue[0] if present else None
            if ready and present:
                queue.popleft()
            accept = not rst and len(queue) < depth
            if accept and valid:
                queue.append(word)
            yield {
                "accept": int(accept),
                "present": int(present),
                "head": head,
                "level": len(queue),
            }
        else:
            _, op, addr, value = row
            if family == "bank":
                regs = {0: ctrl, 4: data, 8: data if ctrl & 1 else 0, 12: pending}
            else:
                regs = {
                    0: ctrl,
                    4: prescale,
                    8: period,
                    12: count,
                    16: irq_en,
                    20: pending,
                }
            result = {
                "error": int(bool(op) and addr not in regs),
                "rdata": regs.get(addr, 0) if op == 1 else 0,
            }
            write = addr if op == 2 else None
            if rst:
                result = {"error": None, "rdata": None}
                count = ctrl = data = pending = irq_en = prescale = period = phase = 0
            elif family == "bank":
                if write == 0:
                    ctrl = value & 15
                if write == 4:
                    data, pending = value & 255, 1
                if write == 12:
                    pending &= ~value
            elif write == 0:
                count = phase = 0
                if value & 4:
                    ctrl &= 2
                    pending = 0
                else:
                    ctrl = value & 3
            else:
                if write == 16:
                    irq_en = value & 1
                if write == 20:
                    pending &= ~value
                if ctrl & 1:
                    phase += 1
                    if phase > prescale:
                        phase = 0
                        count += 1
                        if count > period:
                            count = 0
                            pending = 1
                            if not ctrl & 2:
                                ctrl = 0
                elif write == 4:
                    prescale = value
                elif write == 8:
                    period = value
            if family == "bank":
                result.update(pins=data if ctrl & 1 else 0, pending=pending)
            else:
                result.update(count=count, irq=pending & irq_en)
            yield result


def mismatch(family, rows, actual):
    if len(actual) != len(rows):
        raise ValueError("incomplete sample stream")
    for i, (expected, observed) in enumerate(zip(model(family, rows), actual)):
        for signal, value in expected.items():
            if value is not None and observed[signal] != value:
                return {
                    "cycle": i,
                    "signal": signal,
                    "expected": value,
                    "actual": observed[signal],
                }
    return None
