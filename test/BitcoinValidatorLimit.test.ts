import { loadFixture } from "@nomicfoundation/hardhat-toolbox/network-helpers";
import { expect } from "chai";
import { ethers } from "hardhat";
import { deployBridgeFixture20Validators, deployBridgeFixture21Validators } from "./fixtures";

// A Bitcoin chain supports at most 20 validators (Tapscript multi_a leaf limit)
describe("Bitcoin chain validator limit", function () {
  const sig = "0x" + "11".repeat(64);

  async function govRegister(fixture: any, i: number) {
    return fixture.bridge
      .connect(fixture.validators[i])
      .registerChainGovernance(
        fixture.chain4.id,
        fixture.chain4.chainType,
        100,
        100,
        { key: [4 * i + 1, 4 * i + 2, 4 * i + 3, 4 * i + 4] },
        sig,
        sig
      );
  }

  describe("with 21 validators", function () {
    it("registerChainGovernance should revert for a Bitcoin chain", async function () {
      const fixture = await loadFixture(deployBridgeFixture21Validators);
      expect(await fixture.validatorsc.validatorsCount()).to.equal(21);

      await expect(govRegister(fixture, 0))
        .to.be.revertedWithCustomError(fixture.bridge, "InvalidData")
        .withArgs("TooManyBitcoinValidators");
    });

    it("registerChainGovernance should still work for a Cardano chain", async function () {
      const fixture = await loadFixture(deployBridgeFixture21Validators);

      await expect(
        fixture.bridge
          .connect(fixture.validators[0])
          .registerChainGovernance(fixture.chain1.id, fixture.chain1.chainType, 100, 100, { key: [1, 2, 3, 4] }, sig, sig)
      ).to.emit(fixture.registration, "newChainProposal");
    });
  });

  describe("with 20 validators", function () {
    it("registerChainGovernance should accept a vote for a Bitcoin chain", async function () {
      const fixture = await loadFixture(deployBridgeFixture20Validators);
      expect(await fixture.validatorsc.validatorsCount()).to.equal(20);

      await expect(govRegister(fixture, 0)).to.emit(fixture.registration, "newChainProposal");
    });

    it("registerChain should accept 20 validator entries for a Bitcoin chain", async function () {
      const fixture = await loadFixture(deployBridgeFixture20Validators);
      const extra = Array.from({ length: 15 }, (_, i) => ethers.getAddress(ethers.toBeHex(0x1000 + i, 20)));
      const addrs = [...fixture.validators.map((v: any) => v.address), ...extra];
      const data = addrs.map((addr: string, i: number) => ({
        addr,
        data: { key: [4 * i + 1, 4 * i + 2, 4 * i + 3, 4 * i + 4] },
        keySignature: sig,
        keyFeeSignature: sig,
      }));

      await fixture.bridge.connect(fixture.owner).registerChain(fixture.chain4, 100, 100, data);
      expect(await fixture.claims.isChainRegistered(fixture.chain4.id)).to.be.true;
    });
  });
});
