"""The brain — a small neural network you can watch think.

Deliberately NOT a deep network. Three layers of a few dozen units is enough to
produce behaviour that looks purposeful, and small enough that every activation
fits on screen at once. That legibility is the whole point of the project: a
100-million-parameter model is more capable and teaches nobody anything, because
you cannot see it work.

No framework either — just numpy. A reader can follow every line of the forward
pass, and there is no torch install standing between someone and running this.
"""

import numpy as np


def tanh(x):
    return np.tanh(x)


class Brain:
    """A feed-forward net: senses in, actions out, activations kept for display.

    Weights are plain arrays, so a brain is just numbers. That matters for the
    lesson: nothing here is alive, nothing "wants" anything. Behaviour that
    looks like wanting comes out of matrix multiplication and selection
    pressure, and seeing that with your own eyes is worth more than being told.
    """

    def __init__(self, n_in, n_hidden, n_out, rng=None):
        rng = rng or np.random.default_rng()
        self.shape = (n_in, n_hidden, n_out)

        # Xavier-ish scaling. Too large and every neuron saturates at ±1 on the
        # first frame, so the creature twitches identically forever and looks
        # broken rather than untrained.
        self.w1 = rng.normal(0, np.sqrt(1 / n_in), (n_in, n_hidden))
        self.b1 = np.zeros(n_hidden)
        self.w2 = rng.normal(0, np.sqrt(1 / n_hidden), (n_hidden, n_out))
        self.b2 = np.zeros(n_out)

        # Last activations, kept purely so the inspector can draw them.
        self.a_in = np.zeros(n_in)
        self.a_hidden = np.zeros(n_hidden)
        self.a_out = np.zeros(n_out)

    def think(self, senses):
        self.a_in = np.asarray(senses, dtype=float)
        self.a_hidden = tanh(self.a_in @ self.w1 + self.b1)
        self.a_out = tanh(self.a_hidden @ self.w2 + self.b2)
        return self.a_out

    # ── inheritance ──────────────────────────────────────────────────────
    def copy(self):
        child = Brain(*self.shape)
        for attr in ("w1", "b1", "w2", "b2"):
            setattr(child, attr, getattr(self, attr).copy())
        return child

    def mutate(self, rate=0.10, scale=0.25, rng=None):
        """Perturb a fraction of the weights.

        Mutation is per-weight rather than whole-array: changing everything at
        once destroys whatever the parent had learned, and evolution then never
        accumulates anything. Small changes to a few weights is what lets good
        structure survive while still exploring.
        """
        rng = rng or np.random.default_rng()
        for attr in ("w1", "b1", "w2", "b2"):
            w = getattr(self, attr)
            mask = rng.random(w.shape) < rate
            w += mask * rng.normal(0, scale, w.shape)
        return self
