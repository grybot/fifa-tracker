import type {
  ResultsProvider,
  ProviderFixture,
  ProviderStanding,
  ProviderScorer,
} from "./types";

/** Deterministic, network-free provider for unit/integration tests. Returns
 *  exactly the data it was constructed with. */
export class MockProvider implements ResultsProvider {
  readonly name = "mock";
  constructor(
    private data: {
      fixtures?: ProviderFixture[];
      standings?: ProviderStanding[];
      scorers?: ProviderScorer[];
    } = {},
  ) {}

  async getFixtures(): Promise<ProviderFixture[]> {
    return this.data.fixtures ?? [];
  }
  async getStandings(): Promise<ProviderStanding[]> {
    return this.data.standings ?? [];
  }
  async getScorers(): Promise<ProviderScorer[]> {
    return this.data.scorers ?? [];
  }
}
