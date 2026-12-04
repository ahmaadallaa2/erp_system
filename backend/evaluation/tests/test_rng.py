from django.test import SimpleTestCase

from evaluation.synthetic.rng import RandomStreams


def draws(rng, n=5):
    return [rng.random() for _ in range(n)]


class RandomStreamsTests(SimpleTestCase):
    def test_same_seed_gives_the_same_draws(self):
        self.assertEqual(
            draws(RandomStreams(7).stream("A", "demand")),
            draws(RandomStreams(7).stream("A", "demand")),
        )

    def test_streams_are_independent(self):
        reference = draws(RandomStreams(7).stream("A", "demand"))

        streams = RandomStreams(7)
        draws(streams.stream("A", "payments"), 100)  # extra draws in another stream
        draws(streams.stream("B", "demand"), 100)    # same stream name, other company
        self.assertEqual(draws(streams.stream("A", "demand")), reference)

    def test_stream_is_reused_within_a_run(self):
        streams = RandomStreams(7)
        self.assertIs(streams.stream("A", "basket"), streams.stream("A", "basket"))

    def test_different_seeds_or_names_differ(self):
        self.assertNotEqual(draws(RandomStreams(7).stream("A", "x")), draws(RandomStreams(8).stream("A", "x")))
        self.assertNotEqual(draws(RandomStreams(7).stream("A", "x")), draws(RandomStreams(7).stream("A", "y")))

    def test_known_value_is_stable_across_processes(self):
        # Seeding with a str uses SHA-512, not hash(): independent of PYTHONHASHSEED.
        self.assertEqual(RandomStreams(20261115).stream("A", "probe").randrange(10**9), PROBE)

    def test_seed_must_be_an_int(self):
        with self.assertRaises(TypeError):
            RandomStreams("7")


# random.Random("20261115:A:probe").randrange(10**9) on CPython 3.12
PROBE = 365217582
